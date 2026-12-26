/**
 * RecordScreen.jsx
 * Film yourself working. The camera takes a silent still every few seconds
 * (recordings.js turns them into a ten-second timelapse) and the clock only
 * runs while Drift is open. The screen goes black two seconds in to save
 * battery; stills come from the camera's own frames, so they carry on.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, Linking, Pressable, StatusBar, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { camera } from "./camera";
import { FF, FIRE } from "./theme";
import { CloseIcon, LockIcon, PhoneIcon, VideoIcon } from "./Icons";
import { impact } from "./haptics";
import { Press, RollingTime, clockText } from "./Motion";
import { Spinner } from "./Skeleton";
import { msUntilFinishable } from "./dayPlan";
import { addFrame, dropRecording, finishRecording, frameEvery, recordedMs, startRecording } from "./recordings";
import Tip, { useTip } from "./Tip";
import { tr } from "./i18n";

const DIM_AFTER_MS = 2_000;
const AWAKE_MS = 5_000; // after a tap: long enough to read the clock and press a button
const HINT_MS = 3_000;

function Scrim({ up, height }) {
  return (
    <Svg pointerEvents="none" width="100%" height={height} style={{ position: "absolute", left: 0, right: 0, [up ? "bottom" : "top"]: 0 }}>
      <Defs>
        <LinearGradient id={up ? "rc-u" : "rc-d"} x1="0" y1={up ? "1" : "0"} x2="0" y2={up ? "0" : "1"}>
          <Stop offset="0" stopColor="#070B2A" stopOpacity="0.85" /><Stop offset="1" stopColor="#070B2A" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${up ? "rc-u" : "rc-d"})`} />
    </Svg>
  );
}

function RoundButton({ onPress, label, children }) {
  return (
    <Press onPress={onPress} accessibilityLabel={label} hitSlop={8} style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(7,11,42,0.55)", alignItems: "center", justifyContent: "center" }}>
      {children}
    </Press>
  );
}

const Flip = () => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
    <Path d="M4 11a8 8 0 0 1 13.7-5.200L20 8M20 3.500V8h-4.500M20 13a8 8 0 0 1-13.700 5.200L4 16M4 20.500V16h4.500" stroke="#FFFFFF" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

function RecDot() {
  const o = useSharedValue(1);
  useEffect(() => { o.value = withRepeat(withTiming(0.25, { duration: 900 }), -1, true); }, [o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#FF4B4B" }, a]} />;
}

/** Black over everything. Says so for a moment, then nothing on it is lit or moving. */
function Dark({ onWake }) {
  const [hint, setHint] = useState(true);
  useEffect(() => { const id = setTimeout(() => setHint(false), HINT_MS); return () => clearTimeout(id); }, []);
  return (
    <Animated.View entering={FadeIn.duration(500)} exiting={FadeOut.duration(200)} style={[StyleSheet.absoluteFill, { backgroundColor: "#000000" }]}>
      <Pressable onPress={onWake} accessibilityRole="button" accessibilityLabel={tr("Wake the screen")} style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        {hint && (
          <Animated.View exiting={FadeOut.duration(600)}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, opacity: 0.5 }}><RecDot /><Text style={st.hint}>{tr("Still recording. Tap to wake.")}</Text></View>
          </Animated.View>
        )}
      </Pressable>
    </Animated.View>
  );
}

/** Can't film: say why, and offer the way out. */
function NoCamera({ denied, onCancel, onFallback }) {
  return (
    <View style={[st.fill, { backgroundColor: "#0A1038", justifyContent: "center", padding: 28 }]}>
      <Text style={st.title}>{denied ? tr("Drift can't see your camera") : tr("No camera found")}</Text>
      {denied && <Text style={[st.hint, { marginTop: 10 }]}>{tr("Allow the camera for Drift in Settings to record yourself.")}</Text>}
      <View style={{ height: 24 }} />
      {denied && <Press onPress={() => Linking.openSettings()} style={[st.button, { backgroundColor: "#FFFFFF" }]}><Text style={[st.buttonText, { color: "#0E1B3D" }]}>{tr("Open Settings")}</Text></Press>}
      <Press onPress={onFallback} style={[st.button, { backgroundColor: "rgba(255,255,255,0.18)", marginTop: 10 }]}><Text style={st.buttonText}>{tr("Do it without recording")}</Text></Press>
      <Press onPress={onCancel} haptic="Soft" style={st.quiet}><Text style={st.quietText}>{tr("Not now")}</Text></Press>
    </View>
  );
}

export default function RecordScreen(props) {
  if (!camera.Camera) return <NoCamera {...props} />;
  return <Recorder {...props} />;
}

function Recorder({ session, userId, onRunning, onFinish, onCancel, onFallback }) {
  const { task } = session;
  const total = task.minutes * 60_000;
  const { hasPermission, requestPermission } = camera.useCameraPermission();
  const [asked, setAsked] = useState(false);
  const [side, setSide] = useState("front");
  const device = camera.useCameraDevice(side);
  const format = camera.useCameraFormat(device, [{ videoResolution: { width: 1280, height: 720 } }, { fps: 30 }]);
  const cam = useRef(null);
  const tip = useTip("tip_record");

  const [running, setRunning] = useState(false);
  const [front, setFront] = useState(AppState.currentState === "active");
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [dim, setDim] = useState(false);
  const clock = useRef({ base: 0, since: 0, frameAt: 0, busy: false });
  const dimAt = useRef(0);
  const dark = useRef(false);
  dark.current = dim;

  useEffect(() => { if (!hasPermission) requestPermission().finally(() => setAsked(true)); }, [hasPermission, requestPermission]);

  // Back from the app being closed mid-session: carry on where it stopped.
  useEffect(() => {
    if (session.phase !== "running" || running) return;
    recordedMs(task.id).then((ms) => { clock.current.base = ms; clock.current.frameAt = ms; setElapsed(ms); setRunning(true); });
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setFront(s === "active"));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!running) return;
    activateKeepAwakeAsync("record").catch(() => {});
    return () => { deactivateKeepAwake("record").catch(() => {}); };
  }, [running]);

  const live = running && front && !saving;
  useEffect(() => {
    if (!live) return;
    const c = clock.current, every = frameEvery(task.minutes);
    c.since = Date.now();
    dimAt.current = Date.now() + DIM_AFTER_MS;
    setDim(false);
    const tick = async () => {
      const ms = Math.min(total, c.base + Date.now() - c.since);
      if (!dark.current || ms >= total) setElapsed(ms); // nothing to redraw under the black
      if (ms < total && Date.now() >= dimAt.current) setDim(true);
      if (c.busy || ms < c.frameAt || !cam.current) return;
      c.busy = true;
      try {
        const shot = await cam.current.takeSnapshot({ quality: 60 });
        await addFrame(task.id, shot.path, ms);
        c.frameAt = ms >= total ? Infinity : ms + every;
      } catch {} // the camera isn't warm yet, or was taken by a call: next tick
      c.busy = false;
    };
    const id = setInterval(tick, 500);
    return () => { clearInterval(id); c.base = Math.min(total, c.base + Date.now() - c.since); };
  }, [live, task.id, task.minutes, total]);

  const complete = elapsed >= total;
  useEffect(() => { if (complete) { impact("Heavy"); setDim(false); } }, [complete]);

  const start = async () => {
    await startRecording(task.id);
    clock.current = { base: 0, since: 0, frameAt: 0, busy: false };
    setRunning(true);
    onRunning();
  };
  const stayAwake = () => { dimAt.current = Date.now() + AWAKE_MS; };
  const wake = () => {
    stayAwake();
    if (live) setElapsed(Math.min(total, clock.current.base + Date.now() - clock.current.since));
    setDim(false);
  };

  const finish = useCallback(async () => {
    setSaving(true);
    const minutes = Math.floor(elapsed / 60_000);
    await finishRecording(userId, task, minutes).catch(() => null);
    onFinish(minutes);
  }, [elapsed, onFinish, task, userId]);

  const cancel = () => {
    if (!running) return onCancel();
    Alert.alert(tr("Stop this task?"), tr("You won't earn anything for the time so far."), [
      { text: tr("Keep going"), style: "cancel" },
      { text: tr("Stop"), style: "destructive", onPress: () => { onCancel(); dropRecording(task.id); } },
    ]);
  };

  if (!hasPermission) return asked ? <NoCamera denied onCancel={onCancel} onFallback={onFallback} /> : <View style={[st.fill, { backgroundColor: "#0A1038" }]} />;
  if (!device) return <NoCamera onCancel={onCancel} onFallback={onFallback} />;

  const wait = msUntilFinishable({ startedAt: 0, plannedMinutes: task.minutes, now: elapsed });
  const ready = wait <= 0;
  return (
    <View style={[st.fill, { backgroundColor: "#070B2A" }]} onTouchStart={stayAwake}>
      {/* iOS 27 ignores `hidden`: the clock and battery stay lit there. */}
      <StatusBar barStyle="light-content" hidden={dim} />
      <camera.Camera ref={cam} style={StyleSheet.absoluteFill} device={device} format={format} isActive={front && !saving} video audio={false} />
      <Scrim height={270} /><Scrim up height={340} />

      <View style={st.top} pointerEvents="box-none">
        <View style={{ flex: 1 }}>
          <Text style={st.title} numberOfLines={2}>{task.title}</Text>
          {running && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
              {!dim && <RecDot />}<Text style={st.hint}>{tr("Recording")}</Text>
              <View style={{ width: 6 }} />
              <LockIcon size={14} color="#FFFFFF" strokeWidth={2.3} /><Text style={st.hint}>{tr("Apps locked")}</Text>
            </View>
          )}
        </View>
        {!saving && <RoundButton label={tr("Flip camera")} onPress={() => setSide((s) => (s === "front" ? "back" : "front"))}><Flip /></RoundButton>}
        {!running && <RoundButton label={tr("Close")} onPress={cancel}><CloseIcon size={20} color="#FFFFFF" strokeWidth={2.4} /></RoundButton>}
      </View>

      <View style={st.bottom} pointerEvents="box-none">
        {saving ? (
          <View style={{ alignItems: "center", gap: 14, paddingBottom: 40 }}>
            <Spinner size={28} color="#FFFFFF" />
            <Text style={st.buttonText}>{tr("Making your timelapse…")}</Text>
          </View>
        ) : running ? (
          <>
            <View style={{ alignItems: "center", marginBottom: 14 }}><RollingTime seconds={(total - elapsed) / 1000} size={58} color="#FFFFFF" /></View>
            <Press onPress={finish} disabled={!ready} haptic="Medium" style={[st.button, { backgroundColor: ready ? FIRE.main : "rgba(255,255,255,0.2)" }]}>
              <Text style={[st.buttonText, ready && { color: FIRE.onFire }]}>{ready ? tr("I'm done") : tr("Finish unlocks in {{time}}", { time: clockText(wait / 1000) })}</Text>
            </Press>
            <Press onPress={cancel} haptic="Soft" style={st.quiet}><Text style={st.quietText}>{tr("Stop task")}</Text></Press>
          </>
        ) : (
          <Animated.View entering={FadeInDown.duration(300)}>
            <Press onPress={start} haptic="Heavy" style={[st.button, { backgroundColor: "#FFFFFF", flexDirection: "row", gap: 10 }]}>
              <VideoIcon size={22} color="#0E1B3D" strokeWidth={2.3} />
              <Text style={[st.buttonText, { color: "#0E1B3D" }]}>{tr("Start recording")}</Text>
            </Press>
          </Animated.View>
        )}
      </View>

      {!running && !saving && (
        <Tip tip={tip} dark title={tr("Before you record")} rows={[
          { Icon: PhoneIcon, text: tr("Prop your phone up so it can see you work. Keep Drift open: leaving pauses the clock.") },
          { Icon: LockIcon, text: tr("The video stays on your phone unless you post it. Five still pictures are sent to be checked.") },
        ]} />
      )}

      {dim && running && !saving && <Dark onWake={wake} />}
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1 },
  top: { position: "absolute", top: 72, left: 24, right: 20, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  bottom: { position: "absolute", left: 24, right: 24, bottom: 34 },
  title: { fontFamily: FF.display, fontSize: 30, lineHeight: 35, letterSpacing: -0.8, color: "#FFFFFF" },
  hint: { fontFamily: FF.bodyMed, fontSize: 15, lineHeight: 21, color: "#FFFFFF" },
  button: { height: 62, borderRadius: 31, alignItems: "center", justifyContent: "center" },
  buttonText: { fontFamily: FF.display, fontSize: 17, color: "#FFFFFF" },
  quiet: { height: 54, alignItems: "center", justifyContent: "center" },
  quietText: { fontFamily: FF.bodyMed, fontSize: 16, color: "rgba(255,255,255,0.85)" },
});
