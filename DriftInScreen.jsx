/**
 * DriftInScreen.jsx
 * Deep-focus lock mode. User commits to a task, enters an immersive countdown.
 * BackHandler blocks accidental exits. expo-keep-awake keeps the screen on.
 *
 * Design: the setup page is "the greenhouse door" — one composed session card
 * on warm paper with quiet aurora pools, not a form. Active and done phases
 * live in the night greenhouse (always dark, by design: the focus room is the
 * same room at any hour).
 */
import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TouchableOpacity, TextInput, StyleSheet,
  BackHandler, Alert, Animated, Platform, StatusBar,
  ScrollView, AppState, KeyboardAvoidingView,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import Svg, { Circle as SvgCircle } from "react-native-svg";
import { FF, getTheme } from "./theme";
import { selectionTick } from "./haptics";
import { CheckIcon } from "./Icons";
import Sprout, { LeafGlyph } from "./SproutArt";
import LockboxScreen from "./LockboxScreen";
import PlantSlider from "./PlantSlider";

import { tr } from "./i18n";
import { todayKey } from "./screenTimeStats";
import { FREE_FOCUS_SESSIONS_KEY } from "./freeTier";
// Persisted in-progress session so the countdown survives backgrounding and even
// an app kill — the timer is wall-clock based (an end timestamp), not a ticking
// counter, so it keeps progressing while Drift is closed.
const SESSION_KEY = "drift_driftin_session";

const fmtSecs = s => {
  const h   = Math.floor(s / 3600);
  const m   = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
  return `${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
};

// ── Circular progress ring ────────────────────────────────────
const RING_R    = 108;
const RING_CIRC = 2 * Math.PI * RING_R;

function ProgressRing({ progress, accent, track }) {
  const offset = RING_CIRC * (1 - Math.min(1, Math.max(0, progress)));
  return (
    <Svg width={260} height={260} style={StyleSheet.absoluteFill}>
      {/* Track */}
      <SvgCircle cx={130} cy={130} r={RING_R}
        stroke={track} strokeWidth={6} fill="none" />
      {/* Fill */}
      <SvgCircle cx={130} cy={130} r={RING_R}
        stroke={accent} strokeWidth={6} fill="none"
        strokeDasharray={RING_CIRC}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform="rotate(-90, 130, 130)"
      />
      {/* Glow layer (soft duplicate at lower opacity) */}
      <SvgCircle cx={130} cy={130} r={RING_R}
        stroke={accent} strokeWidth={14} fill="none"
        strokeDasharray={RING_CIRC}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform="rotate(-90, 130, 130)"
        opacity={0.08}
      />
    </Svg>
  );
}

// Most screen time a single Drift In session can pay out, however long it ran.
// Sessions themselves are still unrestricted — a 5-hour deep-work block is a
// fine thing to do, it just doesn't buy more than an hour of phone.
const MAX_EARN_MINS = 60;

// ── Main component ────────────────────────────────────────────
// Memoized: stays mounted in the tab filmstrip; see SocialScreen note.
//
// `lockboxLocked` is true for free accounts: Lockbox is a Pro feature (see
// freeTier.js), so its tab stays visible but sends the user to `onUpgrade`
// instead of opening. The timer is free for everyone, but on the free plan
// (`freeEarnLimited`) only the first session collected each day pays screen
// time — later ones still count for focus and XP. Without that, the timer was
// an unmetered way around the one-task-a-day allowance.
//
// `presetMinutes` / `presetNonce` come from Siri's "Start a Drift In session"
// (StartDriftInIntent); see the effect below.
function DriftInScreen({ onSessionComplete, onSessionStart, onSessionTick, onSessionEnd, onImmersiveChange, lockboxLocked = false, freeEarnLimited = false, onUpgrade, dark = false, presetMinutes, presetNonce }) {
  const theme = getTheme(dark);
  // Setup-phase colors follow the app theme; active/done always use dark forest
  const [phase,   setPhase]   = useState("setup"); // setup | active | done
  // Which kind of session this tab is offering. Lockbox is a sibling of the
  // timer, not a variant of it: it owns its own phases, its own enforcement
  // and its own screen, so it takes the tab over entirely once chosen.
  const [mode,    setMode]    = useState("timer");  // timer | lockbox
  const [task,    setTask]    = useState("");
  const [showInfo, setShowInfo] = useState(false);
  const [dur,     setDur]     = useState(25);
  const [secLeft, setSecLeft] = useState(0);
  const [secTotal,setSecTotal]= useState(0);

  const timerRef  = useRef(null);
  const endAtRef  = useRef(0);     // wall-clock timestamp (ms) the session ends
  const phaseRef  = useRef(phase); // mirror for AppState/listener closures
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const glowAnim  = useRef(new Animated.Value(0.4)).current;

  useEffect(() => { phaseRef.current = phase; }, [phase]);

  // Siri's "Start a Drift In session" (StartDriftInIntent) sends a length of
  // 5-180 min. Snap it onto the slider (15-300 in 15s) and switch to the
  // timer. Never starts the session or interrupts one that is running: a
  // Lockbox owns its own state machine and may be live, so it is left alone.
  // The nonce re-applies the same length if Siri is asked twice.
  useEffect(() => {
    if (!presetNonce || !(presetMinutes > 0) || phaseRef.current !== "setup") return;
    const snapped = Math.max(15, Math.min(300, Math.round(presetMinutes / 15) * 15));
    setMode(m => (m === "lockbox" ? m : "timer"));
    setDur(snapped);
  }, [presetNonce, presetMinutes]);

  // Local day the free plan's paying session was last collected. Device-local
  // like the balance itself; the server never sees timer earnings.
  const [freePaidDay, setFreePaidDay] = useState(null);
  useEffect(() => {
    AsyncStorage.getItem(FREE_FOCUS_SESSIONS_KEY).then(setFreePaidDay).catch(() => {});
  }, []);
  const earnsScreenTime = !freeEarnLimited || freePaidDay !== todayKey();

  const persistSession = (data) => { AsyncStorage.setItem(SESSION_KEY, JSON.stringify(data)).catch(() => {}); };
  const clearPersisted = () => { AsyncStorage.removeItem(SESSION_KEY).catch(() => {}); };

  // Recompute remaining time from the wall clock. Safe to call any time
  // (foreground, every second, after a kill) — it derives from endAtRef, so it's
  // correct no matter how long JS was suspended.
  const recompute = () => {
    const left = Math.max(0, Math.round((endAtRef.current - Date.now()) / 1000));
    setSecLeft(left);
    onSessionTick?.(left);
    if (left <= 0) {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      clearPersisted();
      setPhase("done");
    }
  };

  const startTicking = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    recompute(); // immediate, so the UI is right the instant we (re)start
    timerRef.current = setInterval(recompute, 1000);
  };

  // Restore an in-progress session on mount (e.g. app was killed mid-focus).
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(SESSION_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (!saved?.endAt || !saved?.secTotal) return;
        endAtRef.current = saved.endAt;
        setTask(saved.task || "");
        setSecTotal(saved.secTotal);
        const left = Math.round((saved.endAt - Date.now()) / 1000);
        if (left > 0) {
          setSecLeft(left);
          setPhase("active");
          // Re-sync the parent (shield + live activity); applyBlocking is idempotent.
          onSessionStart?.({ task: saved.task || tr("Drift In"), durationSeconds: left });
          startTicking();
        } else {
          // Finished while we were away — let the user collect what they focused.
          setSecLeft(0);
          setPhase("done");
          clearPersisted();
        }
      } catch {}
    })();
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, []);

  // Recompute the moment the app returns to the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active" && phaseRef.current === "active" && endAtRef.current) startTicking();
    });
    return () => sub.remove();
  }, []);

  // Pulse + glow during active session
  useEffect(() => {
    if (phase !== "active") return;
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(pulseAnim, { toValue: 1.03, duration: 2400, useNativeDriver: true }),
      Animated.timing(pulseAnim, { toValue: 1.0,  duration: 2400, useNativeDriver: true }),
    ]));
    const glow = Animated.loop(Animated.sequence([
      Animated.timing(glowAnim, { toValue: 0.7, duration: 2000, useNativeDriver: true }),
      Animated.timing(glowAnim, { toValue: 0.4, duration: 2000, useNativeDriver: true }),
    ]));
    pulse.start();
    glow.start();
    return () => { pulse.stop(); glow.stop(); };
  }, [phase]);

  // Keep screen awake during session
  useEffect(() => {
    if (phase === "active") activateKeepAwakeAsync();
    else deactivateKeepAwake();
    return () => deactivateKeepAwake();
  }, [phase]);

  // Block back during active session
  useEffect(() => {
    if (phase !== "active") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      Alert.alert(
        tr("Leave session?"),
        tr("Abandoning won't earn any credits."),
        [
          { text: tr("Stay focused"), style: "cancel" },
          { text: tr("Abandon"), style: "destructive", onPress: abandon },
        ]
      );
      return true;
    });
    return () => sub.remove();
  }, [phase]);

  const startSession = () => {
    if (!task.trim()) return;
    const secs = dur * 60;
    endAtRef.current = Date.now() + secs * 1000;
    setSecTotal(secs);
    setSecLeft(secs);
    setPhase("active");
    persistSession({ task: task.trim(), secTotal: secs, endAt: endAtRef.current });
    onSessionStart?.({ task: task.trim(), durationSeconds: secs });
    onSessionTick?.(secs);
    startTicking();
  };

  const abandon = () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    clearPersisted();
    onSessionEnd?.();
    setPhase("setup");
    setSecLeft(0);
  };

  const completeEarly = () => {
    Alert.alert(
      tr("Finish early?"),
      tr("You'll earn credits for the time focused so far."),
      [
        { text: tr("Keep going"), style: "cancel" },
        { text: tr("Finish"), onPress: () => {
          if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
          clearPersisted();
          setPhase("done");
        }},
      ]
    );
  };

  const elapsed       = secTotal - secLeft;
  const focusMins     = Math.max(0, Math.floor(elapsed / 60)); // full minutes focused
  // Screen time = HALF the time drifted in, capped at MAX_EARN_MINS. A 5h
  // session earns the same hour a 2h session does — long sessions are still
  // worth doing for the XP, which is uncapped.
  const creditsEarned = earnsScreenTime ? Math.min(MAX_EARN_MINS, Math.floor(focusMins / 2)) : 0;
  const xpEarned      = focusMins > 0 ? Math.round(focusMins * 1.5 * 0.45 + 8) : 0;
  const progress      = secTotal > 0 ? elapsed / secTotal : 0;

  // Night-greenhouse tokens for the active/done rooms (always dark by design).
  const focusTheme = getTheme(true);
  const focusInk   = focusTheme.ink;
  const focusPaper = focusTheme.paper;
  const focusEarn  = focusTheme.earn;

  // ──────────────────────────────────────────────────────────
  // SETUP — "the greenhouse door"
  // ──────────────────────────────────────────────────────────
  const { ink, paper, earn, fx } = theme;

  // Shared by both setup screens so switching Timer ↔ Lockbox never moves the
  // control under the user's thumb.
  const modePicker = (
    <View style={{
      flexDirection: "row", gap: 6, padding: 4, borderRadius: 13,
      backgroundColor: dark ? "rgba(232,245,236,0.06)" : paper.sand,
      marginBottom: 22,
    }}>
      {[
        { key: "timer",   label: tr("Timer") },
        { key: "lockbox", label: lockboxLocked ? tr("Lockbox · Pro") : tr("Lockbox"), locked: lockboxLocked },
      ].map(opt => {
        const on = mode === opt.key;
        return (
          <TouchableOpacity
            key={opt.key}
            onPress={() => {
              selectionTick();
              if (opt.locked) { onUpgrade?.(); return; }
              setMode(opt.key);
            }}
            style={{
              flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: "center",
              backgroundColor: on ? paper.card : "transparent",
            }}
          >
            <Text style={{
              fontFamily: on ? FF.bodyMed : FF.body, fontSize: 13.5,
              color: on ? ink.deep : ink.mid,
            }}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  // Lockbox runs its own state machine. Only reachable from setup, so a live
  // timer session can never be swapped out from under the user.
  if (mode === "lockbox") {
    return (
      <LockboxScreen
        dark={dark}
        modePicker={modePicker}
        onImmersiveChange={onImmersiveChange}
        onClose={() => setMode("timer")}
        onStarted={(sess) => onSessionStart?.({
          heading: tr("Lockbox"),
          task: sess?.task || tr("Phone in the box"),
          durationSeconds: Math.max(60, Math.round(((sess?.endsAt || 0) - Date.now()) / 1000)),
        })}
        onEnded={() => onSessionEnd?.()}
        onCompleted={(rec) => {
          // Reuse the Drift In payout path so credits, XP and the balance
          // arming all behave identically to a finished focus session.
          onSessionComplete?.({
            credits: rec?.rewardMinutes || 0,
            xp: Math.max(5, Math.round((rec?.rewardMinutes || 0) * 0.6 + 8)),
            task: rec?.task || "Lockbox",
          });
        }}
      />
    );
  }

  if (phase === "setup") {
    const ready = !!task.trim();
    const durLabel = dur >= 60
      ? `${Math.floor(dur / 60)}h ${dur % 60 ? `${dur % 60}m` : ""}`.trim()
      : `${dur}m`;
    return (
      <View style={{ flex: 1, backgroundColor: paper.warm }}>
        <StatusBar barStyle={dark ? "light-content" : "dark-content"} />

        {/* Aurora pools — the same quiet light as the rest of the app */}
        <View pointerEvents="none" style={{
          position: "absolute", top: -120, right: -90,
          width: 300, height: 300, borderRadius: 150,
          backgroundColor: fx.auroraMint,
        }} />
        <View pointerEvents="none" style={{
          position: "absolute", bottom: -130, left: -100,
          width: 280, height: 280, borderRadius: 140,
          backgroundColor: fx.auroraClay,
        }} />

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 24, paddingBottom: 20 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {modePicker}

          {/* Header — editorial */}
          <View style={{ marginBottom: 26 }}>
            <Text style={{
              fontFamily: FF.kicker, fontSize: 10, letterSpacing: 2.4,
              color: ink.faint, marginBottom: 6,
            }}>
              {tr("DEEP FOCUS")}
            </Text>
            <Text style={{ fontFamily: FF.display, fontSize: 40, color: ink.deep, letterSpacing: -0.4 }}>
              {tr("Drift in")}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8, gap: 8 }}>
              <Text style={{ fontFamily: FF.body, fontSize: 14, color: ink.mid, lineHeight: 20, flexShrink: 1 }}>
                {tr("One task, full attention. The rest can wait.")}
              </Text>
              <TouchableOpacity
                onPress={() => setShowInfo(v => !v)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.7}
                style={{
                  width: 20, height: 20, borderRadius: 10,
                  borderWidth: 1.2, borderColor: showInfo ? earn.sage : ink.faint,
                  alignItems: "center", justifyContent: "center",
                  backgroundColor: showInfo ? earn.sageLo : "transparent",
                }}
              >
                <Text style={{
                  fontFamily: FF.serifReg, fontSize: 12, lineHeight: 15,
                  color: showInfo ? earn.sage : ink.faint,
                }}>
                  i
                </Text>
              </TouchableOpacity>
            </View>
            {showInfo && (
              <View style={{
                marginTop: 12,
                backgroundColor: paper.card,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: ink.border,
                padding: 16,
              }}>
                <Text style={s.fieldKicker(ink)}>{tr("HOW IT WORKS")}</Text>
                <Text style={{ fontFamily: FF.body, fontSize: 13, color: ink.mid, lineHeight: 20 }}>
                  {tr("Name the one thing you want to focus on and choose a length. While you're drifted in, your blocked apps stay locked and the timer keeps running even if you close Drift. Finish the session and half of your focused time comes back as screen time — up to a maximum of 60 minutes — plus experience toward your tier, which isn't capped. Abandoning early earns nothing.")}
                </Text>
              </View>
            )}
          </View>

          {/* Session card — one composed object, not a stack of form fields */}
          <View style={{
            backgroundColor: paper.card,
            borderRadius: 26,
            borderWidth: 1,
            borderColor: ink.border,
            padding: 22,
            overflow: "hidden",
          }}>
            {/* Sprout watermark tucked behind the corner */}
            <View pointerEvents="none" style={{
              position: "absolute", right: -18, top: -14,
              opacity: dark ? 0.10 : 0.08,
            }}>
              <Sprout size={110} tone={dark ? "night" : "fresh"} />
            </View>

            {/* Length */}
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
              <Text style={[s.fieldKicker(ink), { marginBottom: 0 }]}>{tr("LENGTH")}</Text>
              <Text style={{ fontFamily: FF.display, fontSize: 24, color: ink.deep, letterSpacing: -0.4 }}>
                {durLabel}
              </Text>
            </View>
            <PlantSlider
              minimumValue={15}
              maximumValue={300}
              step={15}
              value={dur}
              onValueChange={setDur}
              accent={earn.sage}
              track={ink.ghost}
              soil={ink.border}
              textColor={ink.faint}
              leftLabel="15m"
              rightLabel="5h"
            />

            <View style={s.divider(ink)} />

            {/* Earn preview — a quiet divided row, not two shouting boxes */}
            <Text style={s.fieldKicker(ink)}>{tr("YOU'LL EARN")}</Text>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: FF.display, fontSize: 26, color: earn.sage, letterSpacing: -0.4 }}>
                  {earnsScreenTime ? Math.min(MAX_EARN_MINS, Math.floor(dur / 2)) : 0}m
                </Text>
                <Text style={{ fontFamily: FF.body, fontSize: 11, color: ink.mid, marginTop: 2 }}>
                  {!earnsScreenTime ? tr("screen time (used today)")
                    : Math.floor(dur / 2) > MAX_EARN_MINS ? tr("screen time (max)") : tr("screen time")}
                </Text>
              </View>
              <View style={{ width: 1, height: 36, backgroundColor: ink.hairline, marginHorizontal: 16 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: FF.display, fontSize: 26, color: earn.clay, letterSpacing: -0.4 }}>
                  +{Math.round(dur * 1.5 * 0.45 + 8)}
                </Text>
                <Text style={{ fontFamily: FF.body, fontSize: 11, color: ink.mid, marginTop: 2 }}>
                  {tr("experience")}
                </Text>
              </View>
            </View>
            {freeEarnLimited && (
              <TouchableOpacity onPress={() => { selectionTick(); onUpgrade?.(); }} activeOpacity={0.7}>
                <Text style={{ fontFamily: FF.body, fontSize: 12, lineHeight: 17, color: ink.mid, marginTop: 12 }}>
                  {earnsScreenTime
                    ? tr("The free plan earns screen time from 1 focus session a day. Go Pro to earn from every session.")
                    : tr("You've earned from today's free focus session. This one still grows your plant. Go Pro to earn from every session.")}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>

        {/* Bottom dock — the task input lives down here, in thumb reach */}
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 0}
        >
          <View style={{ paddingHorizontal: 22, paddingTop: 8, paddingBottom: 14 }}>
            <View style={{
              backgroundColor: paper.card,
              borderRadius: 22,
              borderWidth: 1,
              borderColor: ink.border,
              padding: 14,
            }}>
              <TextInput
                value={task}
                onChangeText={setTask}
                placeholder={tr("What needs your attention?")}
                placeholderTextColor={ink.faint}
                maxLength={80}
                style={{
                  backgroundColor: paper.sand,
                  borderWidth: 1.2,
                  borderColor: ready ? earn.sage : "transparent",
                  borderRadius: 16,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  fontFamily: FF.bodyMed,
                  fontSize: 15,
                  color: ink.deep,
                }}
                multiline={false}
                returnKeyType="go"
                onSubmitEditing={() => { if (ready) startSession(); }}
                autoFocus={false}
              />
              <TouchableOpacity
                onPress={startSession}
                disabled={!ready}
                activeOpacity={0.85}
                style={[
                  {
                    height: 54,
                    borderRadius: 18,
                    alignItems: "center",
                    justifyContent: "center",
                    flexDirection: "row",
                    gap: 9,
                    marginTop: 10,
                    backgroundColor: ready ? earn.deep : ink.ghost,
                  },
                  ready && fx.glow,
                ]}
              >
                {ready && <LeafGlyph size={15} color={dark ? "#16261C" : "#FAF6EE"} />}
                <Text style={{
                  fontFamily: FF.bodyMed, fontSize: 15, letterSpacing: 0.2,
                  color: ready ? (dark ? "#16261C" : "#FAF6EE") : ink.faint,
                }}>
                  {ready ? tr("Drift in") : tr("Name your task first")}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    );
  }

  // ──────────────────────────────────────────────────────────
  // ACTIVE SESSION — the night greenhouse
  // ──────────────────────────────────────────────────────────
  if (phase === "active") return (
    <View style={{ flex: 1, backgroundColor: focusInk.void }}>
      <StatusBar barStyle="light-content" />

      {/* Aurora — the focus room breathes the same night-greenhouse air */}
      <View pointerEvents="none" style={{
        position: "absolute", top: -110, right: -80,
        width: 280, height: 280, borderRadius: 140,
        backgroundColor: focusTheme.fx.auroraMint,
      }} />
      <View pointerEvents="none" style={{
        position: "absolute", bottom: -120, left: -90,
        width: 260, height: 260, borderRadius: 130,
        backgroundColor: focusTheme.fx.auroraClay,
      }} />

      <View style={s.focusHeader}>
        <Text style={[s.focusKicker, { color: focusInk.faint }]}>{tr("DEEP FOCUS")}</Text>
        <Text style={[s.focusTitle, { color: focusInk.deep }]}>{tr("Drift in")}</Text>
        <View style={[s.focusTaskPill, { backgroundColor: focusEarn.sageLo, borderColor: focusInk.border }]}>
          <LeafGlyph size={14} color={focusEarn.sage} />
          <Text style={[s.focusTaskText, { color: focusInk.deep }]} numberOfLines={2}>{task}</Text>
        </View>
      </View>

      <View style={s.focusCenter}>
        <Animated.View style={{
          width: 260,
          height: 260,
          alignItems: "center", justifyContent: "center",
          transform: [{ scale: pulseAnim }],
        }}>
          <ProgressRing
            progress={progress}
            accent={focusEarn.sage}
            track="rgba(198,242,160,0.10)"
          />
          <View pointerEvents="none" style={{ position: "absolute", opacity: 0.08 }}>
            <Sprout size={210} tone="night" />
          </View>
          <View style={{ alignItems: "center", zIndex: 1 }}>
            <Text style={[s.timerText, { color: focusInk.deep }]}>{fmtSecs(secLeft)}</Text>
            <Text style={[s.timerSub, { color: focusInk.mid }]}>
              {tr("{{floor}}m {{padStart}}s focused", { floor: Math.floor(elapsed / 60), padStart: String(elapsed % 60).padStart(2,"0") })}
            </Text>
          </View>
        </Animated.View>

        {/* Quiet stat tiles — ghost surfaces, no chrome */}
        <View style={s.focusStats}>
          <View style={[s.focusStat, { backgroundColor: focusInk.ghost }]}>
            <Text style={[s.focusStatValue, { color: focusEarn.sage }]}>{Math.max(0, Math.floor(secLeft / 60))}m</Text>
            <Text style={[s.focusStatLabel, { color: focusInk.mid }]}>{tr("remaining")}</Text>
          </View>
          <View style={[s.focusStat, { backgroundColor: focusInk.ghost }]}>
            <Text style={[s.focusStatValue, { color: focusEarn.clay }]}>{Math.round(progress * 100)}%</Text>
            <Text style={[s.focusStatLabel, { color: focusInk.mid }]}>{tr("complete")}</Text>
          </View>
        </View>
      </View>

      <View style={s.focusActions}>
        <TouchableOpacity onPress={completeEarly} style={[s.completeBtn, { backgroundColor: focusEarn.deep }, focusTheme.fx.glow]}>
          <Text style={[s.completeBtnText, { color: focusInk.void }]}>{tr("Complete early")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => Alert.alert(
            tr("Abandon session?"),
            tr("No credits will be earned."),
            [
              { text: tr("Stay focused"), style: "cancel" },
              { text: tr("Abandon"), style: "destructive", onPress: abandon },
            ]
          )}
          style={s.abandonBtn}
        >
          <Text style={[s.abandonText, { color: focusInk.faint }]}>{tr("Abandon session")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  // ──────────────────────────────────────────────────────────
  // DONE
  // ──────────────────────────────────────────────────────────
  return (
    <View style={[s.doneScreen, { backgroundColor: focusInk.void }]}>
      <StatusBar barStyle="light-content" />

      <View pointerEvents="none" style={{
        position: "absolute", top: -100, right: -80,
        width: 260, height: 260, borderRadius: 130,
        backgroundColor: focusTheme.fx.auroraMint,
      }} />
      <View pointerEvents="none" style={{
        position: "absolute", bottom: -110, left: -80,
        width: 240, height: 240, borderRadius: 120,
        backgroundColor: focusTheme.fx.auroraClay,
      }} />

      <View style={[s.doneHero, { backgroundColor: focusEarn.sageLo, borderColor: focusInk.border }]}>
        <Sprout size={116} tone="night" />
      </View>
      <Text style={[s.doneKicker, { color: focusInk.faint }]}>{tr("SESSION COMPLETE")}</Text>
      <Text style={[s.doneTitle, { color: focusInk.deep }]}>{tr("Good work.")}</Text>
      <Text style={[s.doneTask, { color: focusInk.mid }]} numberOfLines={2}>
        {"“"}{task}{"”"}
      </Text>

      {/* Stats — same ghost tiles as the focus room */}
      <View style={s.doneStats}>
        <View style={[s.doneCard, { backgroundColor: focusInk.ghost }]}>
          <Text style={[s.doneVal, { color: focusEarn.sage }]}>{creditsEarned}m</Text>
          <Text style={[s.doneCardLabel, { color: focusInk.mid }]}>{tr("screen time")}</Text>
        </View>
        <View style={[s.doneCard, { backgroundColor: focusInk.ghost }]}>
          <Text style={[s.doneVal, { color: focusEarn.clay }]}>+{xpEarned}</Text>
          <Text style={[s.doneCardLabel, { color: focusInk.mid }]}>{tr("experience")}</Text>
        </View>
      </View>

      <TouchableOpacity
        onPress={() => {
          onSessionComplete({ credits: creditsEarned, xp: xpEarned, task });
          // Spend the free plan's paying session only when it actually paid.
          if (freeEarnLimited && creditsEarned > 0) {
            const day = todayKey();
            setFreePaidDay(day);
            AsyncStorage.setItem(FREE_FOCUS_SESSIONS_KEY, day).catch(() => {});
          }
          onSessionEnd?.();
          setPhase("setup");
          setTask("");
          setDur(25);
        }}
        style={[s.collectBtn, { backgroundColor: focusEarn.deep }, focusTheme.fx.glow]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={[s.collectBtnText, { color: focusInk.void }]}>{tr("Collect rewards")}</Text>
          <CheckIcon size={16} color={focusInk.void} />
        </View>
      </TouchableOpacity>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────
const s = {
  // Setup helpers (functions of ink so they follow the theme)
  fieldKicker: (ink) => ({
    fontFamily: FF.kicker, fontSize: 9, color: ink.faint,
    letterSpacing: 2.4, marginBottom: 10,
  }),
  divider: (ink) => ({
    height: 1, backgroundColor: ink.hairline, marginVertical: 20,
  }),

  // Active
  focusHeader: {
    paddingTop: Platform.OS === "ios" ? 58 : 36,
    paddingHorizontal: 24,
    alignItems: "center",
  },
  focusKicker: { fontFamily: FF.kicker, fontSize: 10, letterSpacing: 2.4, marginBottom: 8 },
  focusTitle: { fontFamily: FF.display, fontSize: 34, letterSpacing: -0.4, marginBottom: 18 },
  focusTaskPill: {
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  focusTaskText: { flexShrink: 1, fontFamily: FF.bodyMed, fontSize: 14, lineHeight: 18, textAlign: "center" },
  focusCenter: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  timerText:  { fontFamily: FF.display, fontSize: 50, letterSpacing: 0 },
  timerSub:   { fontFamily: FF.bodyMed, fontSize: 12, marginTop: 8 },
  focusStats: { flexDirection: "row", gap: 12, width: "100%", marginTop: 26 },
  focusStat: {
    flex: 1,
    borderRadius: 18,
    paddingVertical: 15,
    alignItems: "center",
  },
  focusStatValue: { fontFamily: FF.display, fontSize: 24, letterSpacing: -0.3 },
  focusStatLabel: { fontFamily: FF.body, fontSize: 11, marginTop: 3 },
  focusActions: { paddingHorizontal: 24, paddingBottom: Platform.OS === "ios" ? 48 : 28, gap: 10 },
  completeBtn: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  completeBtnText: { fontFamily: FF.bodyMed, fontSize: 15 },
  abandonBtn: { height: 42, alignItems: "center", justifyContent: "center" },
  abandonText: { fontFamily: FF.body, fontSize: 13 },

  // Done
  doneScreen: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  doneHero: {
    width: 148,
    height: 148,
    borderRadius: 74,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 22,
    overflow: "hidden",
  },
  doneKicker: { fontFamily: FF.kicker, fontSize: 10, letterSpacing: 2.4, marginBottom: 8 },
  doneTitle: { fontFamily: FF.display, fontSize: 38, letterSpacing: -0.5, marginBottom: 10 },
  doneTask:  {
    fontFamily: "PlayfairDisplay_700Bold_Italic", fontSize: 16,
    lineHeight: 22, textAlign: "center", marginBottom: 30,
  },
  doneStats: { flexDirection: "row", gap: 12, width: "100%", marginBottom: 34 },
  doneCard: {
    flex: 1,
    borderRadius: 18,
    paddingVertical: 18,
    alignItems: "center",
  },
  doneVal:      { fontFamily: FF.display, fontSize: 28, letterSpacing: -0.4 },
  doneCardLabel:{ fontFamily: FF.body, fontSize: 11, marginTop: 4 },
  collectBtn: {
    width: "100%",
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  collectBtnText: { fontFamily: FF.bodyMed, fontSize: 15 },
};

export default React.memo(DriftInScreen);
