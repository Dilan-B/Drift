/**
 * TaskSession.jsx
 * The daily loop's screens: the morning plan, the "how will you do it?" sheet,
 * the running session, and the reward question. State: useDailyLoop.js.
 */
import React, { memo, useEffect, useState } from "react";
import { Alert, AppState, StatusBar, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, FadeIn, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from "react-native-reanimated";
import { FF, FIRE, getTheme } from "./theme";
import { CameraIcon, CheckIcon, LockIcon, VideoIcon } from "./Icons";
import { impact } from "./haptics";
import { Press, RollingTime, SPRING, clockText, rise, settle, useClock } from "./Motion";
import { Stars, Wash } from "./Sky";
import SunRing from "./SunRing";
import { Hills } from "./Land";
import RecordScreen from "./RecordScreen";
import { camera } from "./camera";
import Tip, { Button, Sheet, useTip } from "./Tip";
import {
  PLAN_GRANT_MINUTES, PLAN_MIN_TASKS, REWARDS, minutesToNextReward, msUntilFinishable,
} from "./dayPlan";
import { tr } from "./i18n";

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
  return (
    <Animated.View entering={rise(0)}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        <LockIcon size={16} color={ink.deep} strokeWidth={2.3} />
        <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: ink.deep }}>{tr("Apps locked")}</Text>
      </View>
      <Text style={{ fontFamily: FF.display, fontSize: 46, lineHeight: 50, letterSpacing: -1.8, color: ink.deep, marginTop: 6 }}>{tr("Plan your day")}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 18, marginBottom: 6 }}>
        {Array.from({ length: PLAN_MIN_TASKS }, (_, i) => <Slot key={i} filled={i < taskCount} dark={dark} />)}
        <Text style={{ fontFamily: FF.bodyBold, fontSize: 15, color: ink.deep, marginLeft: 5 }}>{Math.min(taskCount, PLAN_MIN_TASKS)}/{PLAN_MIN_TASKS}</Text>
      </View>
      <View>
        {ready
          ? <Button kind="fire" label={tr("Unlock {{minutes}} minutes", { minutes: PLAN_GRANT_MINUTES })} onPress={onConfirm} disabled={busy} dark={dark} />
          : <Button label={tr("Add task")} onPress={onAdd} dark={dark} />}
      </View>
      {repeatCount > 0 && <Button kind="quiet" label={tr("Same as last time ({{count}})", { count: repeatCount })} onPress={onRepeat} dark={dark} />}
    </Animated.View>
  );
}

// ── Start a task ─────────────────────────────────────────────
/** Start task: filming is the way to do it. The other row is for when you can't. */
export function StartTaskSheet({ task, onPick, onClose, dark }) {
  const { ink, paper } = getTheme(dark);
  const tip = useTip("tip_start");
  if (!task || tip.due === undefined) return null;
  if (tip.due) {
    return (
      <Tip tip={tip} dark={dark} title={tr("Two ways to do it")} rows={[
        { Icon: VideoIcon, title: tr("Record yourself"), text: tr("Film your work and get a timelapse at the end.") },
        { Icon: CameraIcon, title: tr("Can't record this one?"), text: tr("Do it, then send a photo, a video or a few words.") },
        { Icon: LockIcon, title: tr("Apps locked"), text: tr("Your distracting apps stay locked until you finish.") },
      ]} />
    );
  }
  return (
    <Sheet onDismiss={onClose} dark={dark}>
      <Text style={[st.title, { color: ink.deep, marginBottom: 20 }]} numberOfLines={2}>{task.title}</Text>
      {!!camera.Camera && (
        <Animated.View entering={rise(1)}>
          <Press onPress={() => onPick("record")} haptic="Heavy" to={0.96} style={st.record}>
            <View style={{ position: "absolute", left: 0, right: 0, bottom: 0 }} pointerEvents="none"><Hills mood="open" height={64} /></View>
            <View style={st.recordDot}><VideoIcon size={30} color={FIRE.onFire} strokeWidth={2.2} /></View>
            <Text style={{ fontFamily: FF.display, fontSize: 28, letterSpacing: -0.8, color: FIRE.onFire }}>{tr("Record yourself")}</Text>
          </Press>
        </Animated.View>
      )}
      <Animated.View entering={rise(2)}>
        <Press onPress={() => onPick("away")} haptic="Medium" style={{ height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: paper.sand }}>
          <Text style={{ fontFamily: FF.display, fontSize: 17, color: ink.deep }}>{tr("Can't record this one?")}</Text>
        </Press>
      </Animated.View>
      <Button kind="quiet" label={tr("Not now")} onPress={onClose} dark={dark} />
    </Sheet>
  );
}

function Ticket({ i, reward, bankMinutes, onPress, dark }) {
  const { ink, paper } = getTheme(dark);
  const off = bankMinutes < reward.costs;
  const fg = off ? ink.mid : FIRE.onFire;
  return (
    <Animated.View entering={settle(i + 1)} style={{ flex: 1 }}>
      <Press onPress={onPress} disabled={off} haptic="Heavy" to={0.96}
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
/** Night over the hills, turning to dawn as the work gets done. */
const LongNight = memo(function LongNight({ progress }) {
  const { width: W, height: H } = useWindowDimensions();
  const dawn = useAnimatedStyle(() => ({ opacity: progress.value * 0.9 }));
  const stars = useAnimatedStyle(() => ({ opacity: 1 - progress.value * 0.7 }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Wash id="night" colors={["#0A1038", "#1B2470"]} canvas="#14406A" stop={1} />
      <Animated.View style={[StyleSheet.absoluteFill, dawn]}><Wash id="dawn" colors={["#0E2B5C", "#17697A"]} canvas="#3DB48A" stop={1} /></Animated.View>
      <Animated.View style={[{ position: "absolute", top: 0 }, stars]}><Stars width={W} height={H * 0.7} /></Animated.View>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}><Hills dark height={H * 0.3} /></View>
    </View>
  );
});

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
  const ringSize = Math.min(272, W - 116);
  useEffect(() => {
    // On a long task a second moves the ring less than a point. Gliding that far
    // would redraw it 120 times a second for the whole task, for nothing.
    const points = Math.abs(done - progress.value) * Math.PI * ringSize;
    progress.value = points < 1 ? done : withTiming(done, { duration: 1000, easing: Easing.linear });
  }, [done, progress, ringSize]);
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
      <LongNight progress={progress} />
      <View style={st.night}>
        <Animated.Text entering={rise(1)} style={st.nightTitle} numberOfLines={3}>{task.title}</Animated.Text>
        <Animated.View entering={settle(1)}>
          <SunRing size={ringSize} progress={progress} t={t} sun={44} stroke={13} track="rgba(255,255,255,0.13)">
            <View style={{ alignItems: "center", gap: 12 }}>
              <RollingTime seconds={(startedAt + total - now) / 1000} size={52} color="#FFFFFF" />
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <LockIcon size={15} color="#B9D0FF" strokeWidth={2.3} />
                <Text style={{ fontFamily: FF.bodyMed, fontSize: 15, color: "#B9D0FF" }}>{tr("Apps locked")}</Text>
              </View>
            </View>
          </SunRing>
        </Animated.View>
        <Animated.View entering={rise(3)} style={{ width: "100%" }}>
          <Button dark kind="fire" onPress={onFinish} disabled={!landed}
            label={landed ? tr("I'm done") : tr("Finish unlocks in {{time}}", { time: clockText(wait / 1000) })} />
          <Button dark kind="quiet" onPress={confirmCancel} label={tr("Stop task")} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

/** Covers the whole app while a task is running. */
export function TaskSessionScreen({ session, userId, onRunning, onFinish, onCancel, onFallback }) {
  if (!session) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 240, backgroundColor: "#0A1038" }]}>
      {session.mode === "record"
        ? <RecordScreen session={session} userId={userId} onRunning={onRunning} onFinish={onFinish} onCancel={onCancel} onFallback={onFallback} />
        : <AwayScreen session={session} onFinish={() => onFinish()} onCancel={onCancel} />}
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
  record: { height: 204, borderRadius: 34, padding: 20, paddingBottom: 62, marginBottom: 12, justifyContent: "space-between", overflow: "hidden", backgroundColor: FIRE.hot },
  recordDot: { width: 60, height: 60, borderRadius: 30, backgroundColor: "rgba(255,255,255,0.45)", alignItems: "center", justifyContent: "center" },
  title: { fontFamily: FF.display, fontSize: 34, lineHeight: 39, letterSpacing: -1.1, paddingHorizontal: 4 },
  text: { fontFamily: FF.body, fontSize: 16, lineHeight: 23, marginTop: 8, paddingHorizontal: 4 },
  saved: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 24, height: 58, paddingHorizontal: 18, marginBottom: 22 },
  night: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24, paddingTop: 92, paddingBottom: 44 },
  nightTitle: { fontFamily: FF.display, fontSize: 32, lineHeight: 37, letterSpacing: -0.9, color: "#FFFFFF", textAlign: "center" },
});
