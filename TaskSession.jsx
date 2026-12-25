/**
 * TaskSession.jsx
 * The daily loop's screens: the morning plan, the "how will you do it?" sheet,
 * the running session, and the reward question. State: useDailyLoop.js.
 *
 * The sheets are plain views, not <Modal>s. They open right as the proof modal
 * or the level-up modal closes, and iOS drops a modal presented while another
 * one is still going away.
 */
import React, { useEffect, useState } from "react";
import { Alert, AppState, Platform, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, FadeIn, FadeInDown, ZoomIn, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from "react-native-reanimated";
import { FF, FIRE, getTheme } from "./theme";
import { CheckIcon, LockIcon, RunIcon } from "./Icons";
import { impact } from "./haptics";
import { Press, RollingTime, SPRING, clockText, rise, useClock } from "./Motion";
import { Stars, Wash } from "./Sky";
import FlightRing from "./FlightRing";
import LockboxScreen from "./LockboxScreen";
import {
  PLAN_GRANT_MINUTES, PLAN_MIN_TASKS, REWARDS, minutesToNextReward, msUntilFinishable,
} from "./dayPlan";
import { tr } from "./i18n";

/** kind: "primary" | "fire" (go!) | "quiet" */
function Button({ label, onPress, dark, disabled, kind = "primary" }) {
  const { ink, earn } = getTheme(dark);
  const bg = disabled ? ink.ghost : { primary: earn.deep, fire: FIRE.main, quiet: "transparent" }[kind];
  const fg = disabled ? ink.mid : { primary: dark ? "#0A1230" : "#FFFFFF", fire: FIRE.onFire, quiet: ink.mid }[kind];
  return (
    <Press onPress={onPress} disabled={disabled} haptic={kind === "quiet" ? "Soft" : "Medium"} style={[st.button, { backgroundColor: bg }]}>
      <Text style={{ fontFamily: kind === "quiet" ? FF.bodyMed : FF.display, fontSize: 17, color: fg }}>{label}</Text>
    </Press>
  );
}

// ── Morning plan ─────────────────────────────────────────────
function Slot({ filled, dark }) {
  const { earn } = getTheme(dark);
  const p = useSharedValue(filled ? 1 : 0);
  useEffect(() => { p.value = withSpring(filled ? 1 : 0, SPRING); }, [filled, p]);
  const a = useAnimatedStyle(() => ({ transform: [{ scaleX: p.value }] }));
  return (
    <View style={{ flex: 1, height: 10, borderRadius: 5, overflow: "hidden", backgroundColor: dark ? "rgba(150,180,255,0.18)" : "rgba(255,255,255,0.75)" }}>
      <Animated.View style={[{ flex: 1, borderRadius: 5, backgroundColor: earn.deep, transformOrigin: "left" }, a]} />
    </View>
  );
}

/** Takes the balance's place on the sky until the day is planned. */
export function PlanCard({ taskCount, repeatCount, onAdd, onRepeat, onConfirm, busy, dark }) {
  const { ink } = getTheme(dark);
  const ready = taskCount >= PLAN_MIN_TASKS;
  // A nudge once there's something to unlock.
  const nudge = useSharedValue(0);
  useEffect(() => {
    nudge.value = ready ? withDelay(500, withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0, { duration: 700 })), -1)) : withTiming(0);
  }, [ready, nudge]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: 1 + nudge.value * 0.025 }] }));
  return (
    <Animated.View entering={rise(0)}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        <LockIcon size={16} color={ink.deep} strokeWidth={2.3} />
        <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: ink.deep }}>{tr("Apps locked")}</Text>
      </View>
      <Text style={{ fontFamily: FF.display, fontSize: 46, lineHeight: 50, letterSpacing: -1.8, color: ink.deep, marginTop: 6 }}>{tr("Plan your day")}</Text>
      <Text style={{ fontFamily: FF.body, fontSize: 16, lineHeight: 23, color: ink.deep, marginTop: 8 }}>
        {tr("Add at least {{count}} tasks to unlock {{minutes}} minutes.", { count: PLAN_MIN_TASKS, minutes: PLAN_GRANT_MINUTES })}
      </Text>
      <View style={{ flexDirection: "row", gap: 7, marginTop: 18, marginBottom: 6 }}>
        {Array.from({ length: PLAN_MIN_TASKS }, (_, i) => <Slot key={i} filled={i < taskCount} dark={dark} />)}
      </View>
      <Animated.View style={a}>
        {ready
          ? <Button kind="fire" label={tr("Unlock {{minutes}} minutes", { minutes: PLAN_GRANT_MINUTES })} onPress={onConfirm} disabled={busy} dark={dark} />
          : <Button label={tr("Add task")} onPress={onAdd} dark={dark} />}
      </Animated.View>
      {repeatCount > 0 && <Button kind="quiet" label={tr("Same as last time ({{count}})", { count: repeatCount })} onPress={onRepeat} dark={dark} />}
    </Animated.View>
  );
}

// ── Bottom sheet ─────────────────────────────────────────────
function Sheet({ onDismiss, dark, children }) {
  const { paper } = getTheme(dark);
  const t = useSharedValue(0);
  useEffect(() => { t.value = withSpring(1, { damping: 19, stiffness: 210, mass: 0.9 }); }, [t]);
  const back = useAnimatedStyle(() => ({ opacity: Math.min(1, t.value) }));
  const card = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - t.value) * 480 }] }));
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 260, justifyContent: "flex-end" }]} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(7,11,42,0.6)" }, back]}>
        <Pressable style={{ flex: 1 }} onPress={onDismiss} accessibilityLabel={tr("Close")} />
      </Animated.View>
      <Animated.View style={[st.sheet, { backgroundColor: paper.warm }, card]}>{children}</Animated.View>
    </View>
  );
}

function Mode({ i, Icon, title, sub, color, onColor, onPress }) {
  return (
    <Animated.View entering={rise(i + 1)} style={{ flex: 1 }}>
      <Press onPress={onPress} haptic="Medium" to={0.94} style={{ flexGrow: 1, minHeight: 214, borderRadius: 32, padding: 18, justifyContent: "space-between", backgroundColor: color }}>
        <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: "rgba(255,255,255,0.24)", alignItems: "center", justifyContent: "center" }}>
          <Icon size={27} color={onColor} strokeWidth={2.2} />
        </View>
        <View>
          <Text style={{ fontFamily: FF.display, fontSize: 22, letterSpacing: -0.5, color: onColor }}>{title}</Text>
          <Text style={{ fontFamily: FF.body, fontSize: 14, lineHeight: 19, color: onColor, marginTop: 5 }}>{sub}</Text>
        </View>
      </Press>
    </Animated.View>
  );
}

/** Start task: pick how to do it. */
export function StartTaskSheet({ task, onPick, onClose, dark }) {
  const { ink } = getTheme(dark);
  if (!task) return null;
  return (
    <Sheet onDismiss={onClose} dark={dark}>
      <Text style={[st.title, { color: ink.deep }]} numberOfLines={2}>{task.title}</Text>
      <Text style={[st.text, { color: ink.mid, marginBottom: 20 }]}>{tr("Your distracting apps stay locked until you finish.")}</Text>
      <View style={{ flexDirection: "row", gap: 12, marginBottom: 6 }}>
        <Mode i={0} Icon={LockIcon} title={tr("Lockbox")} color="#2450F0" onColor="#FFFFFF"
          sub={tr("Put your phone down for the whole task.")} onPress={() => onPick("lockbox")} />
        <Mode i={1} Icon={RunIcon} title={tr("On the go")} color={FIRE.main} onColor={FIRE.onFire}
          sub={tr("Keep your phone with you.")} onPress={() => onPick("away")} />
      </View>
      <Button kind="quiet" label={tr("Not now")} onPress={onClose} dark={dark} />
    </Sheet>
  );
}

function Ticket({ i, reward, bankMinutes, onPress, dark }) {
  const { ink, paper } = getTheme(dark);
  const off = bankMinutes < reward.costs;
  const fg = off ? ink.mid : FIRE.onFire;
  return (
    <Animated.View entering={ZoomIn.delay(120 + i * 90).springify().damping(13).stiffness(210)} style={{ flex: 1 }}>
      <Press onPress={onPress} disabled={off} haptic="Heavy" to={0.92}
        style={{ flexGrow: 1, minHeight: 190, borderRadius: 32, padding: 18, justifyContent: "space-between", backgroundColor: off ? paper.sand : i ? FIRE.main : FIRE.hot }}>
        <View>
          <Text style={{ fontFamily: FF.mark, fontSize: 52, lineHeight: 64, letterSpacing: -2, color: fg }}>{reward.minutes}</Text>
          <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: fg }}>{tr("minutes")}</Text>
        </View>
        <Text style={{ fontFamily: FF.body, fontSize: 13, lineHeight: 18, color: fg }}>
          {off
            ? tr("Needs {{minutes}} more minutes of work", { minutes: reward.costs - bankMinutes })
            : tr("Uses {{minutes}} minutes of work", { minutes: reward.costs })}
        </Text>
      </Press>
    </Animated.View>
  );
}

/** After proof: "do you want screen time?" */
export function RewardSheet({ bankMinutes, onClaim, onClose, dark }) {
  const { ink } = getTheme(dark);
  const missing = minutesToNextReward(bankMinutes);
  return (
    <Sheet onDismiss={onClose} dark={dark}>
      <Text style={[st.title, { color: ink.deep }]}>{missing ? tr("Nice work") : tr("Want screen time?")}</Text>
      <Text style={[st.text, { color: ink.mid, marginBottom: 20 }]}>
        {missing
          ? tr("{{missing}} more minutes of work unlocks {{minutes}} minutes of screen time.", { missing, minutes: REWARDS[0].minutes })
          : tr("{{minutes}} min of work saved", { minutes: bankMinutes })}
      </Text>
      {missing > 0 ? (
        <Button label={tr("OK")} onPress={onClose} dark={dark} />
      ) : (
        <>
          <View style={{ flexDirection: "row", gap: 12, marginBottom: 6 }}>
            {REWARDS.map((r, i) => <Ticket key={r.minutes} i={i} reward={r} bankMinutes={bankMinutes} onPress={() => onClaim(r.minutes)} dark={dark} />)}
          </View>
          <Button kind="quiet" label={tr("No, save it for later")} onPress={onClose} dark={dark} />
        </>
      )}
    </Sheet>
  );
}

// ── Running session ──────────────────────────────────────────
/** Stars falling slowly past, so the rocket reads as moving. */
function DeepSpace() {
  const { width: W, height: H } = useWindowDimensions();
  const y = useSharedValue(0);
  useEffect(() => { y.value = withRepeat(withTiming(1, { duration: 46000, easing: Easing.linear }), -1); }, [y]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: (y.value - 1) * H }] }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Wash id="deep-space" colors={["#0A1038", "#1B2470"]} canvas="#36297F" stop={1} />
      <Animated.View style={[{ position: "absolute", top: 0 }, a]}><Stars width={W} height={H} /><Stars width={W} height={H} /></Animated.View>
    </View>
  );
}

/** Wall-clock countdown: correct after backgrounding or a relaunch. */
function AwayScreen({ session, onFinish, onCancel }) {
  const { task, startedAt } = session;
  const { width: W } = useWindowDimensions();
  const total = task.minutes * 60_000;
  const [now, setNow] = useState(Date.now());
  const t = useClock();
  const progress = useSharedValue(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 1000);
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") tick(); });
    return () => { clearInterval(id); sub.remove(); };
  }, []);
  const done = Math.min(1, Math.max(0, (now - startedAt) / total));
  useEffect(() => { progress.value = withTiming(done, { duration: 1000, easing: Easing.linear }); }, [done, progress]);
  const wait = msUntilFinishable({ startedAt, plannedMinutes: task.minutes, now });
  const landed = wait <= 0;
  useEffect(() => { if (landed) impact("Medium"); }, [landed]);
  const confirmCancel = () => Alert.alert(tr("Stop this task?"), tr("You won't earn anything for the time so far."), [
    { text: tr("Keep going"), style: "cancel" },
    { text: tr("Stop"), style: "destructive", onPress: onCancel },
  ]);
  return (
    <Animated.View entering={FadeIn.duration(450)} style={{ flex: 1 }}>
      <StatusBar barStyle="light-content" />
      <DeepSpace />
      <View style={st.night}>
        <Animated.Text entering={FadeInDown.delay(150).springify()} style={st.nightTitle} numberOfLines={3}>{task.title}</Animated.Text>
        <Animated.View entering={ZoomIn.delay(120).springify().damping(15)}>
          <FlightRing size={Math.min(286, W - 100)} progress={progress} t={t} rocket={46} stroke={13} track="rgba(255,255,255,0.13)">
            <View style={{ alignItems: "center", gap: 12 }}>
              <RollingTime seconds={(startedAt + total - now) / 1000} size={52} color="#FFFFFF" />
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <LockIcon size={15} color="#B9D0FF" strokeWidth={2.3} />
                <Text style={{ fontFamily: FF.bodyMed, fontSize: 15, color: "#B9D0FF" }}>{tr("Apps locked")}</Text>
              </View>
            </View>
          </FlightRing>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(300).springify()} style={{ width: "100%" }}>
          <Button dark kind="fire" onPress={onFinish} disabled={!landed}
            label={landed ? tr("I'm done") : tr("Finish unlocks in {{time}}", { time: clockText(wait / 1000) })} />
          <Button dark kind="quiet" onPress={confirmCancel} label={tr("Stop task")} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

/** Covers the whole app while a task is running. */
export function TaskSessionScreen({ session, onRunning, onLost, onFinish, onCancel, dark }) {
  if (!session) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 240, backgroundColor: "#0A1038" }]}>
      {session.mode === "lockbox" ? (
        <LockboxScreen
          dark={dark}
          preset={session.task}
          onClose={onCancel}
          onStarted={onRunning}
          onEnded={(rec) => {
            if (rec.status === "completed") onFinish(rec.minutes);
            else if (rec.status === "forfeited") onLost();
            else onCancel();
          }}
        />
      ) : (
        <AwayScreen session={session} onFinish={() => onFinish()} onCancel={onCancel} />
      )}
    </View>
  );
}

/** One line on Today: work saved up, tap to claim. */
export function SavedWorkRow({ bankMinutes, onPress, dark }) {
  if (!bankMinutes) return null;
  const missing = minutesToNextReward(bankMinutes);
  const { ink, paper } = getTheme(dark);
  const fg = missing ? ink.deep : FIRE.onFire;
  return (
    <Animated.View entering={rise(0)}>
      <Press onPress={onPress} style={[st.saved, { backgroundColor: missing ? paper.sand : FIRE.hot }]}>
        <CheckIcon size={18} color={fg} strokeWidth={2.6} />
        <Text style={{ flex: 1, fontFamily: FF.bodyBold, fontSize: 15, color: fg }}>{tr("{{minutes}} min of work saved", { minutes: bankMinutes })}</Text>
        <Text style={{ fontFamily: FF.bodyBold, fontSize: 15, color: fg }}>{missing ? tr("{{minutes}} min to go", { minutes: missing }) : tr("Claim")}</Text>
      </Press>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  sheet: { borderTopLeftRadius: 40, borderTopRightRadius: 40, padding: 22, paddingTop: 28, paddingBottom: Platform.OS === "ios" ? 34 : 20 },
  title: { fontFamily: FF.display, fontSize: 34, lineHeight: 39, letterSpacing: -1.1, paddingHorizontal: 4 },
  text: { fontFamily: FF.body, fontSize: 16, lineHeight: 23, marginTop: 8, paddingHorizontal: 4 },
  button: { height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", marginTop: 10 },
  saved: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 24, height: 58, paddingHorizontal: 18, marginBottom: 22 },
  night: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24, paddingTop: 92, paddingBottom: 44 },
  nightTitle: { fontFamily: FF.display, fontSize: 32, lineHeight: 37, letterSpacing: -0.9, color: "#FFFFFF", textAlign: "center" },
});
