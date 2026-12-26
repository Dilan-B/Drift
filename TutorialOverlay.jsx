/**
 * TutorialOverlay.jsx
 * Scenes you swipe through, each one filling the bar, then the door
 * (DoorScene.jsx), which opens onto the app. Two sets of scenes:
 *   kind="first"   a new account: how Drift works
 *   kind="update"  an existing one: what's new (whatsNew.js decides who and when)
 */
import React, { useEffect, useRef, useState } from "react";
import { StatusBar, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, Extrapolation, FadeOut, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useReducedMotion,
  useSharedValue, cancelAnimation, runOnJS,
  withDelay, withRepeat, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { useArrived } from "./Opening";
import { FF, FIRE } from "./theme";
import { BoltIcon, CameraIcon, ChartIcon, ChatIcon, CheckIcon, ClockIcon, FriendsTabIcon, LockIcon, ProfileTabIcon, SpeakerIcon, TodayTabIcon, UsersIcon, VideoIcon } from "./Icons";
import { impact, notify } from "./haptics";
import { Burst, FastClock, Press, RollingTime, SPRING, settle, useClock } from "./Motion";
import { Stars, Sun } from "./Sky";
import DoorScene from "./DoorScene";
import { Door } from "./Land";
import SunRing from "./SunRing";
import { Heart } from "./postBits";
import { tr } from "./i18n";

const CL = Extrapolation.CLAMP;
const LOOP = [
  { sky: ["#0A1B40", "#0F4A5E", "#1F8A70"], stars: true, get title() { return tr("Your apps start locked"); }, get body() { return tr("Every morning, the apps that steal your time are closed."); } },
  { sky: ["#0F45D8", "#2563F5", "#3B78FF"], get title() { return tr("Plan your day"); }, get body() { return tr("Add two tasks and you get 30 minutes."); } },
  { sky: ["#070B2A", "#101A52", "#1E2C7A"], stars: true, get title() { return tr("Do the work"); }, get body() { return tr("Start a task and your apps lock again. Record yourself, or send a photo when you can't."); } },
  { sky: ["#0A3A46", "#11705E", "#2FA878"], get title() { return tr("Prove it, earn time"); }, get body() { return tr("Show what you did, then take 15 or 30 minutes of screen time."); } },
  { sky: ["#0B4F6C", "#1380A8", "#3FB6D3"], get title() { return tr("Post it to friends"); }, get body() { return tr("Share the timelapse of your work. Friends can like it and comment, and only they can see it."); } },
  { sky: ["#0A5A45", "#17936A", "#4CCB8C"], get title() { return tr("Just three tabs"); }, get body() { return tr("Today is your plan. Friends is for posts and pacts. Profile has your stats and settings."); } },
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
  [UsersIcon, "#1B74F5"], [SpeakerIcon, "#F2B111"], [BoltIcon, "#12A5C8"],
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
      shut.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) });
      ring.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
    }],
  ], () => { shut.value = withTiming(0); drop.value = 0; ring.value = 0; });
  const lock = useAnimatedStyle(() => ({ opacity: Math.min(1, drop.value * 2), transform: [{ scale: 1.35 - drop.value * 0.35 }] }));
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
    tick.value = active ? withDelay(delay + 420, withTiming(1, { duration: 200 })) : 0;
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
    [1250, () => { setSec(1800); sun.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }); impact("Medium"); }],
  ], () => { setSec(0); sun.value = 0; });
  const rise = useAnimatedStyle(() => ({ opacity: Math.min(1, sun.value * 3), transform: [{ translateY: 210 * (1 - sun.value) }, { scale: 0.7 + sun.value * 0.3 }] }));
  const num = useAnimatedStyle(() => ({ opacity: Math.min(1, sun.value * 2), transform: [{ translateY: 40 * (1 - sun.value) }] }));
  return (
    <View style={s.stage}>
      <Animated.View style={[{ position: "absolute", top: -34 }, rise]}><Sun size={170} /></Animated.View>
      <Animated.View style={[{ position: "absolute", top: 116 }, num]}><RollingTime seconds={sec} size={50} color="#0E1B3D" tight /></Animated.View>
      <View style={{ position: "absolute", bottom: 6, left: 30, right: 30, gap: 12 }}>
        <PlanTask active={active} title={tr("Finish my essay")} minutes={45} color={FIRE.hot} from={-380} delay={200} tilt={-2} />
        <PlanTask active={active} title={tr("Go for a run")} minutes={30} color="#12A86B" from={380} delay={600} tilt={1.5} />
      </View>
    </View>
  );
}

// ── 3. Do it ─────────────────────────────────────────────────
function WorkScene({ active }) {
  const t = useClock(active);
  const p = useSharedValue(0);
  // The ring and the clock read the same value, on the UI thread.
  const left = useDerivedValue(() => 1500 * (1 - p.value));
  const speed = useDerivedValue(() => { const e = p.value / 0.82; return Math.sqrt(Math.max(0, 2 * Math.min(e, 1 - e))); });
  useEffect(() => {
    if (!active) { cancelAnimation(p); p.value = 0; return; }
    p.value = withDelay(250, withTiming(0.82, { duration: 5200, easing: Easing.inOut(Easing.quad) }));
  }, [active, p]);
  return (
    <View style={s.stage}>
      <SunRing size={250} progress={p} t={t} sun={38} stroke={12}>
        <View style={{ alignItems: "center", gap: 10 }}>
          <LockIcon size={26} color="#8FB4FF" strokeWidth={2.2} />
          <FastClock left={left} speed={speed} size={44} color="#FFFFFF" />
        </View>
      </SunRing>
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
      focus.value = withTiming(1, { duration: 380, easing: Easing.out(Easing.cubic) });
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
          <Animated.View entering={settle()} exiting={FadeOut} style={s.stamp}>
            <CheckIcon size={52} color="#FFFFFF" strokeWidth={3} />
          </Animated.View>
          <View style={{ position: "absolute", bottom: -8, flexDirection: "row", gap: 12 }}>
            {[15, 30].map((m, i) => (
              <Animated.View key={m} entering={settle(i + 3)} exiting={FadeOut} style={[s.chip, i === 1 && { backgroundColor: FIRE.hot }]}>
                <Text style={s.chipText}>+{m}</Text>
              </Animated.View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

// ── 5. Post it ───────────────────────────────────────────────
const PEOPLE = ["#2450F0", FIRE.hot, FIRE.main];
const NIGHT = "#0B2B33";

/** A desk filmed all day: the sun crosses the window, the page fills up. */
function DeskFilm({ day }) {
  const sun = useAnimatedStyle(() => ({ opacity: interpolate(day.value, [0.7, 0.95], [1, 0], CL), transform: [{ translateX: -34 + day.value * 108 }, { translateY: 30 - Math.sin(day.value * Math.PI) * 34 }] }));
  const dusk = useAnimatedStyle(() => ({ opacity: interpolate(day.value, [0.62, 1], [0, 0.85], CL) }));
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: day.value }] }));
  return (
    <>
      <View style={s.window}>
        <Animated.View style={[{ position: "absolute", width: 34, height: 34, borderRadius: 17, backgroundColor: "#FFD45E" }, sun]} />
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#101A52" }, dusk]} />
      </View>
      <Svg width={196} height={150} viewBox="0 0 196 150" style={{ position: "absolute", bottom: 0 }}>
        <Path d="M50 104 C50 64 66 52 98 52 C130 52 146 64 146 104 Z" fill="#2FA878" />
        <Circle cx={98} cy={30} r={22} fill="#F3C9A5" />
        <Path d="M75 30 C73 6 84 2 98 2 C113 2 123 8 121 30 C114 24 108 17 104 14 C96 22 86 24 75 30 Z" fill="#3B2A24" />
        <Rect x={0} y={102} width={196} height={48} fill="#7A5236" />
        <Rect x={60} y={72} width={76} height={34} rx={5} fill="#DCE6FA" />
      </Svg>
      <View style={s.film}><Animated.View style={[{ flex: 1, borderRadius: 3, backgroundColor: "#FFFFFF", transformOrigin: "left" }, bar]} /></View>
    </>
  );
}

function PostScene({ active }) {
  const up = useSharedValue(0), day = useSharedValue(0), like = useSharedValue(0);
  const [likes, setLikes] = useState(0);
  const [said, setSaid] = useState(false);
  useScript(active, [
    [150, () => {
      up.value = withTiming(1, { duration: 620, easing: Easing.out(Easing.cubic) });
      day.value = withDelay(300, withTiming(1, { duration: 3600, easing: Easing.inOut(Easing.quad) }));
    }],
    [1300, () => { setLikes(1); like.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) }); impact("Medium"); }],
    [1750, () => setLikes(2)],
    [2100, () => setLikes(3)],
    [2500, () => { setSaid(true); impact("Light"); }],
  ], () => { cancelAnimation(day); up.value = 0; day.value = 0; like.value = 0; setLikes(0); setSaid(false); });
  const card = useAnimatedStyle(() => ({ opacity: Math.min(1, up.value * 2), transform: [{ translateY: 150 * (1 - up.value) }, { scale: 0.86 + up.value * 0.14 }, { rotate: "-3deg" }] }));
  const heart = useAnimatedStyle(() => ({ opacity: like.value, transform: [{ scale: 0.7 + like.value * 0.3 }] }));
  return (
    <View style={s.stage}>
      <Animated.View style={[s.post, card]}>
        <DeskFilm day={day} />
        <View style={s.poster}>
          <View style={[s.face, { backgroundColor: PEOPLE[1] }]} />
          <Text style={s.posterText} numberOfLines={1}>{tr("Finish my essay")}</Text>
        </View>
      </Animated.View>
      <Animated.View style={[s.likes, heart]}>
        <Heart on color="#0E1B3D" /><Text allowFontScaling={false} style={s.likeCount}>{likes || 1}</Text>
      </Animated.View>
      {said && (
        <Animated.View entering={settle()} exiting={FadeOut} style={s.said}>
          <View style={[s.face, { backgroundColor: PEOPLE[0] }]} />
          <Text style={s.saidText} numberOfLines={1}>{tr("Nice work!")}</Text>
        </Animated.View>
      )}
    </View>
  );
}

// ── 6. The three tabs ────────────────────────────────────────
const TABS = [
  [TodayTabIcon, () => tr("Today")], [FriendsTabIcon, () => tr("Friends")], [ProfileTabIcon, () => tr("Profile")],
];
const TAB_W = 98;
const Face = ({ color, size = 34 }) => <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
const Row = () => <View style={{ height: 38, borderRadius: 14, marginBottom: 9, backgroundColor: "#FFFFFF" }} />;
const MINI = [
  <><View style={{ alignItems: "center", marginBottom: 12 }}><Sun size={78} /></View><Row /><Row /></>,
  <>
    <View style={{ flexDirection: "row", gap: 9, marginBottom: 14 }}>{PEOPLE.map((c) => <Face key={c} color={c} />)}</View>
    <View style={{ height: 132, borderRadius: 20, backgroundColor: "#17936A", alignItems: "center", justifyContent: "center" }}><VideoIcon size={38} color="#FFFFFF" strokeWidth={2.2} /></View>
    <View style={{ marginTop: 9 }}><Heart on color="#0E1B3D" /></View>
  </>,
  <>
    <View style={{ alignItems: "center", marginBottom: 14 }}><Face color={FIRE.main} size={68} /></View>
    <View style={{ flexDirection: "row", gap: 9, marginBottom: 9 }}>
      {[ClockIcon, ChartIcon].map((Icon, i) => <View key={i} style={{ flex: 1, height: 66, borderRadius: 18, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}><Icon size={26} color="#17936A" strokeWidth={2.3} /></View>)}
    </View>
    <Row />
  </>,
];

function MiniScreen({ i, x }) {
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: (i - x.value) * 214 }] }));
  return <Animated.View style={[StyleSheet.absoluteFill, { padding: 20, paddingTop: 26 }, a]}>{MINI[i]}</Animated.View>;
}

/** Lit by where the highlight is, so a label is never white on white. */
function MiniTab({ i, x }) {
  const [Icon, label] = TABS[i];
  const lit = useAnimatedStyle(() => ({ opacity: interpolate(Math.abs(x.value - i), [0.2, 0.7], [1, 0], CL) }));
  const face = (color) => <><Icon size={26} color={color} /><Text style={[s.tabText, { color }]} numberOfLines={1} adjustsFontSizeToFit>{label()}</Text></>;
  return (
    <View style={{ width: TAB_W }}>
      <View style={s.tabFace}>{face("#55628A")}</View>
      <Animated.View style={[s.tabFace, StyleSheet.absoluteFill, lit]}>{face("#FFFFFF")}</Animated.View>
    </View>
  );
}

function TabsScene({ active }) {
  const x = useSharedValue(0);
  const [on, setOn] = useState(0);
  // Round and round while you read: each tab gets its turn.
  useEffect(() => {
    if (!active) { setOn(0); return; }
    const id = setInterval(() => setOn((n) => (n + 1) % TABS.length), 1700);
    return () => clearInterval(id);
  }, [active]);
  useEffect(() => { x.value = withTiming(on, { duration: 420, easing: Easing.inOut(Easing.cubic) }); }, [on, x]);
  const blob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * TAB_W }] }));
  return (
    <View style={s.stage}>
      <View style={s.mini}>{TABS.map((_, i) => <MiniScreen key={i} i={i} x={x} />)}</View>
      <View style={s.tabs}>
        <Animated.View style={[s.tabBlob, blob]} />
        {TABS.map((_, i) => <MiniTab key={i} i={i} x={x} />)}
      </View>
    </View>
  );
}

// ── What's new: arrival ──────────────────────────────────────
function NewScene({ active }) {
  const open = useSharedValue(0);
  const [fire, setFire] = useState(0);
  useScript(active, [
    [450, () => { open.value = withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.cubic) }); impact("Light"); }],
    [1100, () => { setFire((n) => n + 1); notify(true); }],
  ], () => { open.value = 0; });
  return (
    <View style={s.stage}>
      <View style={{ position: "absolute" }}><Burst fire={fire} radius={230} count={34} /></View>
      <Door width={180} open={open} />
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
      ring.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
      setFire((n) => n + 1); impact("Heavy"); notify(true);
    }],
  ], () => { strike.value = 0; stamp.value = 0; ring.value = 0; });
  const fade = useAnimatedStyle(() => ({ opacity: 1 - strike.value * 0.45 }));
  const line = useAnimatedStyle(() => ({ transform: [{ rotate: "-9deg" }, { scaleX: strike.value }] }));
  const price = useAnimatedStyle(() => ({ transform: [{ scale: 1 - Math.min(1, stamp.value) * 0.12 }] }));
  const free = useAnimatedStyle(() => ({ opacity: Math.min(1, stamp.value * 2), transform: [{ rotate: "-7deg" }, { scale: 1.35 - stamp.value * 0.35 }] }));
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

const SCENES = [LockScene, PlanScene, WorkScene, ProofScene, PostScene, TabsScene];
const FIRST = LOOP.map((p, i) => ({ ...p, get title() { return p.title; }, get body() { return p.body; }, Scene: SCENES[i] }));
const NEWS = [
  { Scene: NewScene, sky: ["#0B1250", "#2450F0", "#6F9BFF"], stars: true, get title() { return tr("Drift is brand new"); }, get body() { return tr("New look, new rules, and a lot less to figure out."); } },
  { Scene: FreeScene, sky: ["#0A5A45", "#17936A", "#4CCB8C"], get title() { return tr("And it's free"); }, get body() { return tr("No limits and nothing to pay through January 30."); } },
];
// "Apps start locked" is the biggest change for someone who knew the old app.
const PAGE_SETS = { first: FIRST, update: [...NEWS, ...FIRST] };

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

function StepCell({ i, x, W }) {
  const a = useAnimatedStyle(() => ({ transform: [{ scaleX: interpolate(x.value / W, [i - 1, i], [0, 1], CL) }] }));
  return (
    <View style={s.cell}><Animated.View style={[s.cellFill, a]} /></View>
  );
}

export default function TutorialOverlay({ kind = "first", arrive, dark, onCovered, onDone }) {
  const pages = PAGE_SETS[kind];
  const opened = useArrived();
  const LAST = pages.length;
  const { width: W, height: H } = useWindowDimensions();
  const x = useSharedValue(0);
  const scroller = useRef(null);
  const [page, setPage] = useState(0);
  const [held, setHeld] = useState(false);
  const [clear, setClear] = useState(false);
  const fade = useSharedValue(0);
  // Once the tour hides the app, the app takes its place behind the door.
  const covered = useRef(onCovered);
  useEffect(() => {
    const ready = () => covered.current?.();
    fade.value = withTiming(1, { duration: 380 }, (ok) => { if (ok) { arrive.value = 0; runOnJS(ready)(); } });
    return () => { arrive.value = 1; };
  }, [fade, arrive]);

  const onScroll = useAnimatedScrollHandler((e) => { x.value = e.contentOffset.x; });
  const goTo = (i) => { scroller.current?.scrollTo({ x: i * W, animated: true }); setPage(i); };

  const root = useAnimatedStyle(() => ({ opacity: fade.value }));
  const pad = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(x.value / W, [LAST - 1, LAST], [H, 0], CL) }] }));
  // The skies leave with the last page, so the doorway looks onto the app.
  const skies = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(x.value / W, [LAST - 1, LAST], [0, -H], CL) }] }));
  const nav = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(x.value / W, [LAST - 1, LAST - 0.4], [0, 190], CL) }] }));
  const top = useAnimatedStyle(() => ({ opacity: interpolate(x.value / W, [LAST - 1, LAST - 0.4], [1, 0], CL) }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 500 }, root]} accessibilityViewIsModal>
      {!clear && <StatusBar barStyle="light-content" />}
      {!clear && (
        <>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, skies]}>
            {pages.map((p, i) => <PageSky key={i} page={p} i={i} x={x} W={W} H={H} />)}
          </Animated.View>
          <Animated.ScrollView
            ref={scroller} horizontal pagingEnabled bounces={false} showsHorizontalScrollIndicator={false}
            scrollEnabled={page < LAST && !held} scrollEventThrottle={16} onScroll={onScroll}
            onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
          >
            {pages.map((p, i) => <Page key={i} page={p} active={opened && page === i} i={i} x={x} W={W} H={H} />)}
            <View style={{ width: W }} />
          </Animated.ScrollView>
        </>
      )}
      <Animated.View pointerEvents={page === LAST ? "auto" : "none"} style={[StyleSheet.absoluteFill, pad]}>
        <DoorScene active={page === LAST} arrive={arrive} dark={dark} onHolding={setHeld} onClear={() => setClear(true)} onDone={onDone} />
      </Animated.View>
      {!clear && (
        <>
          <Animated.View pointerEvents={page < LAST ? "box-none" : "none"} style={[s.top, top]}>
            <View style={s.steps}>{pages.map((_, i) => <StepCell key={i} i={i} x={x} W={W} />)}</View>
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
  steps: { flex: 1, flexDirection: "row", gap: 5 },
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
  post: { width: 196, height: 318, borderRadius: 32, backgroundColor: NIGHT, overflow: "hidden", alignItems: "center" },
  window: { position: "absolute", top: 66, width: 116, height: 84, borderRadius: 14, backgroundColor: "#8FD3F0", overflow: "hidden", alignItems: "flex-start" },
  film: { position: "absolute", left: 18, right: 18, bottom: 16, height: 5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.35)" },
  poster: { position: "absolute", top: 14, left: 14, right: 14, flexDirection: "row", alignItems: "center", gap: 9 },
  face: { width: 32, height: 32, borderRadius: 16 },
  posterText: { flex: 1, fontFamily: FF.bodyBold, fontSize: 14, color: "#FFFFFF" },
  likes: { position: "absolute", right: "50%", marginRight: -142, top: 96, flexDirection: "row", alignItems: "center", gap: 8, height: 54, paddingHorizontal: 16, borderRadius: 27, backgroundColor: "#FFFFFF" },
  likeCount: { fontFamily: FF.num, fontSize: 20, minWidth: 16, color: "#0E1B3D" },
  said: { position: "absolute", left: 28, bottom: 34, maxWidth: 250, flexDirection: "row", alignItems: "center", gap: 10, padding: 10, paddingRight: 20, borderRadius: 27, backgroundColor: "#FFFFFF" },
  saidText: { flexShrink: 1, fontFamily: FF.bodyBold, fontSize: 16, color: "#0E1B3D" },
  mini: { position: "absolute", top: 0, width: 214, height: 326, borderRadius: 36, backgroundColor: "#DCEBFF", overflow: "hidden" },
  tabs: { position: "absolute", bottom: -6, flexDirection: "row", height: 82, padding: 7, borderRadius: 41, backgroundColor: "#FFFFFF" },
  tabBlob: { position: "absolute", left: 7, top: 7, bottom: 7, width: TAB_W, borderRadius: 34, backgroundColor: "#0E7A56" },
  tabFace: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4 },
  tabText: { fontFamily: FF.bodyMed, fontSize: 13, paddingHorizontal: 4 },
  chipText: { fontFamily: FF.num, fontSize: 22, color: "#0E1B3D" },
});
