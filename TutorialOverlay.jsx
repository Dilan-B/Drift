/**
 * TutorialOverlay.jsx
 * Scenes you swipe through, each one filling the fuel bar, then the launch pad
 * (LaunchScene.jsx), which hands over to the app. Two sets of scenes:
 *   kind="first"   a new account: how Drift works
 *   kind="update"  an existing one: what's new (whatsNew.js decides who and when)
 */
import React, { useEffect, useRef, useState } from "react";
import { StatusBar, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, Extrapolation, FadeOut, ZoomIn, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { FF, FIRE } from "./theme";
import { BoltIcon, CameraIcon, ChatIcon, CheckIcon, LockIcon, SpeakerIcon, UsersIcon, VideoIcon } from "./Icons";
import { impact, notify } from "./haptics";
import { Burst, Press, RollingTime, SPRING, useClock } from "./Motion";
import { Stars, Sun } from "./Sky";
import FlightRing from "./FlightRing";
import LaunchScene from "./LaunchScene";
import Rocket, { Flame } from "./RocketArt";
import { tr } from "./i18n";

const CL = Extrapolation.CLAMP;
const LOOP = [
  { sky: ["#14184A", "#51408F", "#C25A74"], stars: true, get title() { return tr("Your apps start locked"); }, get body() { return tr("Every morning, the apps that steal your time are closed."); } },
  { sky: ["#0F45D8", "#2563F5", "#3B78FF"], get title() { return tr("Plan your day"); }, get body() { return tr("Add two tasks and you get 30 minutes."); } },
  { sky: ["#070B2A", "#101A52", "#1E2C7A"], stars: true, get title() { return tr("Do the work"); }, get body() { return tr("Start a task and your apps lock again. Put your phone down, or take it with you."); } },
  { sky: ["#36297F", "#8A3A78", "#B8405E"], get title() { return tr("Prove it, earn time"); }, get body() { return tr("Show what you did, then take 15 or 30 minutes of screen time."); } },
];

/** Runs `steps` ([ms, fn]) each time the page becomes active. */
function useScript(active, steps, reset) {
  useEffect(() => {
    if (!active) { reset?.(); return; }
    const ids = steps.map(([ms, fn]) => setTimeout(fn, ms));
    return () => ids.forEach(clearTimeout);
  }, [active]);
}

// ── 1. Apps lock ─────────────────────────────────────────────
const APPS = [
  [VideoIcon, "#FF3B5C"], [CameraIcon, "#C63BE0"], [ChatIcon, "#1FB866"],
  [UsersIcon, "#1B74F5"], [SpeakerIcon, "#FF8A1F"], [BoltIcon, "#12A5C8"],
];

function AppTile({ i, t, shut }) {
  const [Icon, color] = APPS[i];
  const col = i % 3, row = Math.floor(i / 3);
  const a = useAnimatedStyle(() => ({
    transform: [
      { translateX: (col - 1) * 104 * (1 - shut.value * 0.16) + Math.sin(t.value * 0.9 + i * 2) * 5 * (1 - shut.value) },
      { translateY: (row - 0.5) * 112 * (1 - shut.value * 0.16) + Math.sin(t.value * 1.3 + i * 1.4) * 9 * (1 - shut.value) },
      { rotate: `${Math.sin(t.value * 0.8 + i) * 5 * (1 - shut.value)}deg` },
      { scale: 1 - shut.value * 0.1 },
    ],
  }));
  const dim = useAnimatedStyle(() => ({ opacity: shut.value * 0.72 }));
  return (
    <Animated.View style={[{ position: "absolute", width: 84, height: 84, borderRadius: 24, backgroundColor: color, alignItems: "center", justifyContent: "center", overflow: "hidden" }, a]}>
      <Icon size={36} color="#FFFFFF" strokeWidth={2.2} />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#1B1D4E" }, dim]} />
    </Animated.View>
  );
}

function LockScene({ active }) {
  const t = useClock(active);
  const shut = useSharedValue(0), drop = useSharedValue(0), ring = useSharedValue(0);
  useScript(active, [
    [750, () => { drop.value = withTiming(1, { duration: 260, easing: Easing.in(Easing.cubic) }); }],
    [1010, () => {
      impact("Heavy");
      drop.value = withSequence(withTiming(1.18, { duration: 70 }), withSpring(1, { damping: 9, stiffness: 260 }));
      shut.value = withSpring(1, { damping: 12, stiffness: 160 });
      ring.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
    }],
  ], () => { shut.value = withTiming(0); drop.value = 0; ring.value = 0; });
  const lock = useAnimatedStyle(() => ({ opacity: Math.min(1, drop.value * 2), transform: [{ scale: interpolate(drop.value, [0, 1, 1.18], [3.4, 1, 0.84]) }] }));
  const wave = useAnimatedStyle(() => ({ opacity: ring.value > 0 ? (1 - ring.value) * 0.8 : 0, transform: [{ scale: 1 + ring.value * 2.4 }] }));
  return (
    <View style={s.stage}>
      {APPS.map((_, i) => <AppTile key={i} i={i} t={t} shut={shut} />)}
      <Animated.View style={[s.lockWave, wave]} />
      <Animated.View style={[s.lock, lock]}><LockIcon size={50} color="#FFFFFF" strokeWidth={2.4} /></Animated.View>
    </View>
  );
}

// ── 2. Plan → sunrise ────────────────────────────────────────
function PlanTask({ title, minutes, color, from, delay, active, tilt }) {
  const p = useSharedValue(0), tick = useSharedValue(0);
  useEffect(() => {
    p.value = active ? withDelay(delay, withSpring(1, SPRING)) : withTiming(0, { duration: 200 });
    tick.value = active ? withDelay(delay + 420, withSpring(1, { damping: 8, stiffness: 240 })) : 0;
  }, [active, delay, p, tick]);
  const a = useAnimatedStyle(() => ({ opacity: Math.min(1, p.value * 2), transform: [{ translateX: from * (1 - p.value) }, { rotate: `${tilt * p.value}deg` }] }));
  const k = useAnimatedStyle(() => ({ transform: [{ scale: tick.value }] }));
  return (
    <Animated.View style={[s.task, a]}>
      <View style={{ width: 10, height: 40, borderRadius: 5, backgroundColor: color }} />
      <View style={{ flex: 1 }}>
        <Text style={s.taskTitle} numberOfLines={1}>{title}</Text>
        <Text style={s.taskSub}>{tr("{{minutes}} minutes", { minutes })}</Text>
      </View>
      <Animated.View style={[s.tick, k]}><CheckIcon size={18} color="#FFFFFF" strokeWidth={3} /></Animated.View>
    </Animated.View>
  );
}

function PlanScene({ active }) {
  const [sec, setSec] = useState(0);
  const sun = useSharedValue(0);
  useScript(active, [
    [250, () => impact("Light")], [650, () => impact("Light")],
    [1250, () => { setSec(1800); sun.value = withSpring(1, { damping: 12, stiffness: 50 }); impact("Medium"); }],
  ], () => { setSec(0); sun.value = 0; });
  const rise = useAnimatedStyle(() => ({ opacity: Math.min(1, sun.value * 3), transform: [{ translateY: 210 * (1 - sun.value) }, { scale: 0.7 + sun.value * 0.3 }] }));
  const num = useAnimatedStyle(() => ({ opacity: Math.min(1, sun.value * 2), transform: [{ translateY: 40 * (1 - sun.value) }] }));
  return (
    <View style={s.stage}>
      <Animated.View style={[{ position: "absolute", top: -34 }, rise]}><Sun size={170} /></Animated.View>
      <Animated.View style={[{ position: "absolute", top: 116 }, num]}><RollingTime seconds={sec} size={50} color="#0E1B3D" tight /></Animated.View>
      <View style={{ position: "absolute", bottom: 6, left: 30, right: 30, gap: 12 }}>
        <PlanTask active={active} title={tr("Finish my essay")} minutes={45} color={FIRE.main} from={-380} delay={200} tilt={-2} />
        <PlanTask active={active} title={tr("Go for a run")} minutes={30} color="#12A86B" from={380} delay={600} tilt={1.5} />
      </View>
    </View>
  );
}

// ── 3. Do it ─────────────────────────────────────────────────
function WorkScene({ active }) {
  const t = useClock(active);
  const p = useSharedValue(0);
  const [sec, setSec] = useState(1500);
  useEffect(() => {
    if (!active) { p.value = 0; setSec(1500); return; }
    p.value = withDelay(350, withTiming(0.82, { duration: 4200, easing: Easing.inOut(Easing.cubic) }));
    const t0 = Date.now();
    const id = setInterval(() => {
      const k = Math.min(1, Math.max(0, (Date.now() - t0 - 350) / 4200));
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      setSec(Math.round((1500 * (1 - e * 0.82)) / 60) * 60);
      if (k >= 1) clearInterval(id);
    }, 160);
    return () => clearInterval(id);
  }, [active, p]);
  return (
    <View style={s.stage}>
      <FlightRing size={258} progress={p} t={t} rocket={42} stroke={12}>
        <View style={{ alignItems: "center", gap: 10 }}>
          <LockIcon size={26} color="#8FB4FF" strokeWidth={2.2} />
          <RollingTime seconds={sec} size={44} color="#FFFFFF" />
        </View>
      </FlightRing>
    </View>
  );
}

// ── 4. Prove it ──────────────────────────────────────────────
function Corner({ style }) {
  return <Svg width={44} height={44} style={[{ position: "absolute" }, style]}><Path d="M4 40 L4 16 Q4 4 16 4 L40 4" stroke="#FFFFFF" strokeWidth={6} strokeLinecap="round" fill="none" /></Svg>;
}

function ProofScene({ active }) {
  const scan = useSharedValue(0), focus = useSharedValue(0);
  const [ok, setOk] = useState(false);
  const [fire, setFire] = useState(0);
  const reduce = useReducedMotion();
  useScript(active, [
    [100, () => {
      focus.value = withSpring(1, { damping: 10, stiffness: 120 });
      scan.value = reduce ? 0 : withRepeat(withTiming(1, { duration: 780, easing: Easing.inOut(Easing.quad) }), 2, true);
    }],
    [1750, () => { setOk(true); setFire((n) => n + 1); notify(true); }],
  ], () => { scan.value = 0; focus.value = 0; setOk(false); });
  const frame = useAnimatedStyle(() => ({ transform: [{ scale: 1.25 - focus.value * 0.25 }] }));
  const line = useAnimatedStyle(() => ({ opacity: scan.value > 0 && scan.value < 1 ? 1 : 0, transform: [{ translateY: scan.value * 214 }] }));
  return (
    <View style={s.stage}>
      <View style={s.page}>
        {[0.9, 1, 0.7, 0.95, 0.85, 0.5].map((w, i) => (
          <View key={i} style={{ height: i ? 9 : 16, width: `${w * 100}%`, borderRadius: 5, marginBottom: 14, backgroundColor: i ? "#C9D5F2" : "#2450F0" }} />
        ))}
      </View>
      <Animated.View style={[s.frame, frame]}>
        <Corner style={{ top: 0, left: 0 }} />
        <Corner style={{ top: 0, right: 0, transform: [{ rotate: "90deg" }] }} />
        <Corner style={{ bottom: 0, right: 0, transform: [{ rotate: "180deg" }] }} />
        <Corner style={{ bottom: 0, left: 0, transform: [{ rotate: "270deg" }] }} />
        <Animated.View style={[s.scan, line]} />
      </Animated.View>
      <View style={{ position: "absolute" }}><Burst fire={fire} radius={210} /></View>
      {ok && (
        <>
          <Animated.View entering={ZoomIn.springify().damping(9).stiffness(230)} exiting={FadeOut} style={s.stamp}>
            <CheckIcon size={52} color="#FFFFFF" strokeWidth={3} />
          </Animated.View>
          <View style={{ position: "absolute", bottom: -8, flexDirection: "row", gap: 12 }}>
            {[15, 30].map((m, i) => (
              <Animated.View key={m} entering={ZoomIn.delay(260 + i * 140).springify().damping(9)} exiting={FadeOut} style={[s.chip, i === 1 && { backgroundColor: FIRE.hot }]}>
                <Text style={s.chipText}>+{m}</Text>
              </Animated.View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

// ── What's new: arrival ──────────────────────────────────────
function NewScene({ active }) {
  const t = useClock(active);
  const y = useSharedValue(1), power = useSharedValue(0);
  const [fire, setFire] = useState(0);
  useScript(active, [
    [200, () => { power.value = withTiming(0.8, { duration: 300 }); y.value = withSpring(0, { damping: 13, stiffness: 42 }); impact("Medium"); }],
    [1150, () => { setFire((n) => n + 1); notify(true); }],
  ], () => { y.value = 1; power.value = 0; });
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: y.value * 620 + Math.sin(t.value * 1.6) * 9 }, { rotate: `${8 + Math.sin(t.value * 1.1) * 2}deg` }] }));
  return (
    <View style={s.stage}>
      <View style={{ position: "absolute" }}><Burst fire={fire} radius={230} count={34} /></View>
      <Animated.View style={[{ alignItems: "center" }, a]}>
        <Rocket width={138} />
        <View style={{ position: "absolute", top: 220 }}><Flame width={138} power={power} t={t} /></View>
      </Animated.View>
    </View>
  );
}

// ── What's new: free ─────────────────────────────────────────
function FreeScene({ active }) {
  const strike = useSharedValue(0), stamp = useSharedValue(0), ring = useSharedValue(0);
  const [fire, setFire] = useState(0);
  useScript(active, [
    [450, () => { strike.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) }); impact("Light"); }],
    [1050, () => { stamp.value = withTiming(1, { duration: 240, easing: Easing.in(Easing.cubic) }); }],
    [1290, () => {
      stamp.value = withSequence(withTiming(1.12, { duration: 70 }), withSpring(1, { damping: 9, stiffness: 260 }));
      ring.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
      setFire((n) => n + 1); impact("Heavy"); notify(true);
    }],
  ], () => { strike.value = 0; stamp.value = 0; ring.value = 0; });
  const fade = useAnimatedStyle(() => ({ opacity: 1 - strike.value * 0.45 }));
  const line = useAnimatedStyle(() => ({ transform: [{ rotate: "-9deg" }, { scaleX: strike.value }] }));
  const price = useAnimatedStyle(() => ({ transform: [{ scale: 1 - Math.min(1, stamp.value) * 0.12 }] }));
  const free = useAnimatedStyle(() => ({ opacity: Math.min(1, stamp.value * 2), transform: [{ rotate: "-7deg" }, { scale: interpolate(stamp.value, [0, 1, 1.12], [2.8, 1, 0.88]) }] }));
  const wave = useAnimatedStyle(() => ({ opacity: ring.value > 0 ? (1 - ring.value) * 0.8 : 0, transform: [{ scale: 0.6 + ring.value * 1.5 }] }));
  return (
    <View style={s.stage}>
      <Animated.View style={[{ position: "absolute", top: 26 }, price]}>
        <Animated.Text allowFontScaling={false} style={[s.price, fade]}>$4.99</Animated.Text>
        <Animated.View style={[s.strike, line]} />
      </Animated.View>
      <Animated.View style={[s.freeWave, wave]} />
      <View style={{ position: "absolute", top: 220 }}><Burst fire={fire} radius={220} count={34} /></View>
      <Animated.View style={[s.free, free]}>
        <Text allowFontScaling={false} adjustsFontSizeToFit numberOfLines={1} style={s.freeText}>{tr("Free")}</Text>
      </Animated.View>
    </View>
  );
}

// ── What's new: two tabs ─────────────────────────────────────
function TabsScene({ active }) {
  const p = useSharedValue(0);
  useScript(active, [
    [700, () => { p.value = withSpring(1, { damping: 14, stiffness: 90 }); impact("Medium"); }],
  ], () => { p.value = 0; });
  const left = useAnimatedStyle(() => ({ transform: [{ translateX: -82 * p.value }, { rotate: `${-6 * p.value}deg` }] }));
  const right = useAnimatedStyle(() => ({ transform: [{ translateX: 82 * p.value }, { rotate: `${6 * p.value}deg` }] }));
  return (
    <View style={s.stage}>
      {[0, 1, 2, 3].map((i) => <Leftover key={i} i={i} p={p} />)}
      <Animated.View style={[s.phone, { backgroundColor: "#FFFFFF" }, right]}>
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
          {["#2450F0", "#0E9F6E", FIRE.main].map((c) => <View key={c} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c }} />)}
        </View>
        {[1, 0.8, 0.9].map((w, i) => <View key={i} style={{ height: 24, width: `${w * 100}%`, borderRadius: 9, marginBottom: 9, backgroundColor: "#DCE6FA" }} />)}
        <Text style={s.phoneTab} numberOfLines={1} adjustsFontSizeToFit>{tr("Profile")}</Text>
      </Animated.View>
      <Animated.View style={[s.phone, { backgroundColor: "#CFE0FF" }, left]}>
        <View style={{ alignItems: "center", marginBottom: 4 }}><Sun size={58} /></View>
        {[1, 1].map((_, i) => <View key={i} style={{ height: 26, borderRadius: 10, marginBottom: 8, backgroundColor: "#FFFFFF" }} />)}
        <Text style={s.phoneTab} numberOfLines={1} adjustsFontSizeToFit>{tr("Today")}</Text>
      </Animated.View>
    </View>
  );
}

/** One of the old screens, thrown clear. */
function Leftover({ i, p }) {
  const a = useAnimatedStyle(() => ({
    opacity: 1 - p.value,
    transform: [{ translateX: (i % 2 ? 1 : -1) * (54 + p.value * 230) }, { translateY: (i < 2 ? -62 : 62) * (1 + p.value * 1.6) }, { rotate: `${(i % 2 ? 1 : -1) * p.value * 70}deg` }],
  }));
  return <Animated.View style={[{ position: "absolute", width: 92, height: 112, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.42)" }, a]} />;
}

const FIRST = LOOP.map((p, i) => ({ ...p, get title() { return LOOP[i].title; }, get body() { return LOOP[i].body; }, Scene: [LockScene, PlanScene, WorkScene, ProofScene][i] }));
const NEWS = [
  { Scene: NewScene, sky: ["#0B1250", "#2450F0", "#6F9BFF"], stars: true, get title() { return tr("Drift is brand new"); }, get body() { return tr("New look, new rules, and a lot less to figure out."); } },
  { Scene: FreeScene, sky: ["#7A1F4E", "#D9482B", "#FF8A3D"], get title() { return tr("And it's free"); }, get body() { return tr("No limits and nothing to pay through January 30."); } },
];
const TWO_TABS = { Scene: TabsScene, sky: ["#0B4F6C", "#1380A8", "#3FB6D3"], get title() { return tr("Two tabs, that's it"); }, get body() { return tr("Today is for your tasks. Profile has your friends, blocked apps and settings."); } };
// "Apps start locked" is the biggest change for someone who knew the old app.
const PAGE_SETS = { first: FIRST, update: [...NEWS, ...FIRST, TWO_TABS] };

// ── Frame ────────────────────────────────────────────────────
function PageSky({ page: { sky, stars }, i, x, W, H }) {
  // Each sky sits on top of the one before, so only the newcomer fades.
  const a = useAnimatedStyle(() => ({ opacity: i === 0 ? 1 : interpolate(x.value / W, [i - 1, i], [0, 1], CL) }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, a]}>
      <Svg width={W} height={H}>
        <Defs>
          <LinearGradient id={`ps${i}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={sky[0]} /><Stop offset="0.55" stopColor={sky[1]} /><Stop offset="1" stopColor={sky[2]} />
          </LinearGradient>
        </Defs>
        <Rect width={W} height={H} fill={`url(#ps${i})`} />
      </Svg>
      {stars && <View style={StyleSheet.absoluteFill}><Stars width={W} height={H * 0.6} /></View>}
    </Animated.View>
  );
}

function Page({ page: { Scene, title, body }, active, i, x, W, H }) {
  const art = useAnimatedStyle(() => {
    const d = x.value / W - i;
    return { opacity: interpolate(Math.abs(d), [0, 0.8], [1, 0], CL), transform: [{ translateX: d * W * 0.35 }, { scale: interpolate(Math.abs(d), [0, 1], [1, 0.72], CL) }, { rotate: `${d * -8}deg` }] };
  });
  const copy = useAnimatedStyle(() => {
    const d = x.value / W - i;
    return { opacity: interpolate(Math.abs(d), [0, 0.55], [1, 0], CL), transform: [{ translateX: d * W * -0.25 }] };
  });
  return (
    <View style={{ width: W, height: H, overflow: "hidden" }}>
      <Animated.View style={[{ position: "absolute", top: H * 0.155, left: 0, right: 0, height: H * 0.4, justifyContent: "center" }, art]}>
        <Scene active={active} />
      </Animated.View>
      <Animated.View style={[{ position: "absolute", top: H * 0.605, left: 28, right: 28 }, copy]}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.body}>{body}</Text>
      </Animated.View>
    </View>
  );
}

function FuelCell({ i, x, W }) {
  const a = useAnimatedStyle(() => ({ transform: [{ scaleX: interpolate(x.value / W, [i - 1, i], [0, 1], CL) }] }));
  return (
    <View style={s.cell}><Animated.View style={[s.cellFill, a]} /></View>
  );
}

export default function TutorialOverlay({ kind = "first", onCovered, onDone }) {
  const pages = PAGE_SETS[kind];
  const LAST = pages.length;
  const { width: W, height: H } = useWindowDimensions();
  const x = useSharedValue(0);
  const scroller = useRef(null);
  const [page, setPage] = useState(0);
  const [held, setHeld] = useState(false);
  const [lifted, setLifted] = useState(false);
  const fade = useSharedValue(0);
  useEffect(() => { fade.value = withTiming(1, { duration: 380 }); }, [fade]);

  const onScroll = useAnimatedScrollHandler((e) => { x.value = e.contentOffset.x; });
  const goTo = (i) => { scroller.current?.scrollTo({ x: i * W, animated: true }); setPage(i); };

  const root = useAnimatedStyle(() => ({ opacity: fade.value }));
  const pad = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(x.value / W, [LAST - 1, LAST], [H, 0], CL) }] }));
  const nav = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(x.value / W, [LAST - 1, LAST - 0.4], [0, 190], CL) }] }));
  const top = useAnimatedStyle(() => ({ opacity: interpolate(x.value / W, [LAST - 1, LAST - 0.4], [1, 0], CL) }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 500 }, root]} accessibilityViewIsModal>
      {!lifted && <StatusBar barStyle="light-content" />}
      {!lifted && (
        <>
          {pages.map((p, i) => <PageSky key={i} page={p} i={i} x={x} W={W} H={H} />)}
          <Animated.ScrollView
            ref={scroller} horizontal pagingEnabled bounces={false} showsHorizontalScrollIndicator={false}
            scrollEnabled={page < LAST && !held} scrollEventThrottle={16} onScroll={onScroll}
            onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
          >
            {pages.map((p, i) => <Page key={i} page={p} active={page === i} i={i} x={x} W={W} H={H} />)}
            <View style={{ width: W }} />
          </Animated.ScrollView>
        </>
      )}
      <Animated.View pointerEvents={page === LAST ? "auto" : "none"} style={[StyleSheet.absoluteFill, pad]}>
        <LaunchScene active={page === LAST} onHolding={setHeld} onLift={() => setLifted(true)} onCovered={onCovered} onDone={onDone} />
      </Animated.View>
      {!lifted && (
        <>
          <Animated.View pointerEvents={page < LAST ? "box-none" : "none"} style={[s.top, top]}>
            <View style={s.fuel}>{pages.map((_, i) => <FuelCell key={i} i={i} x={x} W={W} />)}</View>
            <Press onPress={() => goTo(LAST)} hitSlop={14}><Text style={s.skip}>{tr("Skip")}</Text></Press>
          </Animated.View>
          <Animated.View pointerEvents={page < LAST ? "auto" : "none"} style={[s.nav, nav]}>
            <Press haptic="Medium" onPress={() => goTo(page + 1)} style={s.next}><Text style={s.nextText}>{tr("Next")}</Text></Press>
          </Animated.View>
        </>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  stage: { height: 340, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: FF.display, fontSize: 40, lineHeight: 45, letterSpacing: -1, paddingRight: 6, color: "#FFFFFF" },
  body: { fontFamily: FF.body, fontSize: 18, lineHeight: 26, color: "rgba(255,255,255,0.86)", marginTop: 12 },
  top: { position: "absolute", top: 66, left: 28, right: 28, flexDirection: "row", alignItems: "center", gap: 18 },
  fuel: { flex: 1, flexDirection: "row", gap: 5 },
  cell: { flex: 1, height: 7, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.24)", overflow: "hidden" },
  cellFill: { flex: 1, borderRadius: 4, backgroundColor: FIRE.hot, transformOrigin: "left" },
  skip: { fontFamily: FF.bodyMed, fontSize: 15, color: "#FFFFFF" },
  nav: { position: "absolute", left: 24, right: 24, bottom: 48 },
  next: { height: 64, borderRadius: 32, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  nextText: { fontFamily: FF.display, fontSize: 18, color: "#0E1B3D" },
  lock: { position: "absolute", width: 116, height: 116, borderRadius: 58, backgroundColor: FIRE.main, alignItems: "center", justifyContent: "center" },
  lockWave: { position: "absolute", width: 116, height: 116, borderRadius: 58, borderWidth: 4, borderColor: FIRE.main },
  task: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: "#FFFFFF", borderRadius: 24, padding: 14, paddingRight: 16 },
  taskTitle: { fontFamily: FF.bodyBold, fontSize: 17, color: "#0E1B3D" },
  taskSub: { fontFamily: FF.body, fontSize: 13, color: "#55628A", marginTop: 2 },
  tick: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#0E9F6E", alignItems: "center", justifyContent: "center" },
  page: { width: 172, height: 216, borderRadius: 18, backgroundColor: "#FFFFFF", padding: 22, transform: [{ rotate: "-4deg" }] },
  frame: { position: "absolute", width: 264, height: 272 },
  scan: { position: "absolute", top: 26, left: 18, right: 18, height: 5, borderRadius: 3, backgroundColor: FIRE.hot },
  stamp: { position: "absolute", width: 112, height: 112, borderRadius: 56, backgroundColor: "#0E9F6E", alignItems: "center", justifyContent: "center" },
  chip: { backgroundColor: "#FFFFFF", borderRadius: 24, paddingVertical: 11, paddingHorizontal: 20 },
  price: { fontFamily: FF.num, fontSize: 58, letterSpacing: -2, color: "#FFFFFF", paddingHorizontal: 8 },
  strike: { position: "absolute", left: -6, right: -6, top: 49, height: 9, borderRadius: 5, backgroundColor: "#0E1B3D", transformOrigin: "left" },
  free: { position: "absolute", top: 152, maxWidth: 320, borderRadius: 44, paddingHorizontal: 34, paddingVertical: 16, backgroundColor: FIRE.hot },
  freeText: { fontFamily: FF.mark, fontSize: 76, lineHeight: 96, letterSpacing: -3, color: "#0E1B3D" },
  freeWave: { position: "absolute", top: 110, width: 220, height: 220, borderRadius: 110, borderWidth: 5, borderColor: FIRE.hot },
  phone: { position: "absolute", width: 150, height: 262, borderRadius: 30, padding: 18, paddingTop: 24 },
  phoneTab: { position: "absolute", left: 14, right: 14, bottom: 18, textAlign: "center", fontFamily: FF.display, fontSize: 18, color: "#0E1B3D" },
  chipText: { fontFamily: FF.num, fontSize: 22, color: "#0E1B3D" },
});
