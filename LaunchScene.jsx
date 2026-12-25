/**
 * LaunchScene.jsx
 * The end of the tutorial. Hold the button: the engine lights, smoke builds, the
 * ground shakes and the phone rumbles harder and harder. Let go early and it dies
 * down. Hold to the end and the rocket takes you through the clouds into the app.
 *
 *  hold    0..1  how far through the hold we are (falls back to 0 on release)
 *  launch  0..1  the flight, once it's committed
 *  out     0..1  the clouds parting over the app
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, Extrapolation, FadeIn, FadeOut, ZoomIn, cancelAnimation, interpolate, runOnJS, useAnimatedReaction,
  useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { FF, FIRE } from "./theme";
import { impact, notify } from "./haptics";
import { useClock } from "./Motion";
import Rocket, { Flame, ROCKET_RATIO } from "./RocketArt";
import { Cloud, Stars, STARS } from "./Sky";
import { tr } from "./i18n";

const HOLD_MS = 2800;
const FLIGHT_MS = 3000;
const COVERED = 0.86; // the point in the flight where cloud fills the screen
const ROCKET_W = 124;
const PUFFS = 38;
const EMBERS = 16;
const OVER = 40; // scenery drawn past the edges, so shaking never shows a seam
const STREAKS = 18;
const CL = Extrapolation.CLAMP;

function Puff({ i, t, power, W }) {
  const dir = i % 2 ? 1 : -1;
  const seed = ((i * 61.8) % 100) / 100;
  const reach = W * (0.18 + ((i * 29) % 50) / 100);
  const speed = 0.42 + ((i * 17) % 30) / 100;
  const base = 120;
  const a = useAnimatedStyle(() => {
    const p = power.value;
    const life = (t.value * speed + seed) % 1;
    return {
      opacity: Math.min(1, p * 1.6) * (1 - life) * Math.min(1, life * 8),
      transform: [
        { translateX: dir * (16 + life * reach * (0.45 + p)) },
        { translateY: -life * life * 80 * p + 6 },
        { scale: 0.35 + life * 1.9 * (0.4 + p) },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: "absolute", width: base, height: base, marginLeft: -base / 2, marginTop: -base / 2 }, a]}>
      <Svg width={base} height={base}>
        <Defs>
          <RadialGradient id={`pf${i % 3}`} cx="0.5" cy="0.4" r="0.5">
            <Stop offset="0" stopColor={["#FFF1E4", "#FFD9BF", "#E6ECFF"][i % 3]} stopOpacity="0.95" />
            <Stop offset="0.65" stopColor={["#E8D9DF", "#E3B7A6", "#A9B6DC"][i % 3]} stopOpacity="0.6" />
            <Stop offset="1" stopColor="#8592B5" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx={base / 2} cy={base / 2} r={base / 2} fill={`url(#pf${i % 3})`} />
      </Svg>
    </Animated.View>
  );
}

function Ember({ i, t, power, W }) {
  const seed = ((i * 38.2) % 100) / 100, dir = i % 2 ? 1 : -1;
  const reach = 40 + ((i * 53) % 100) / 100 * W * 0.5, height = 70 + ((i * 71) % 100) * 1.9;
  const a = useAnimatedStyle(() => {
    const life = (t.value * (0.9 + (i % 4) * 0.22) + seed) % 1;
    const p = interpolate(power.value, [0.25, 1], [0, 1], CL);
    return {
      opacity: p * (1 - life),
      transform: [{ translateX: dir * life * reach }, { translateY: -Math.sin(life * Math.PI * 0.8) * height * p }, { scale: 1.2 - life }],
    };
  });
  return <Animated.View style={[{ position: "absolute", width: 7, height: 7, borderRadius: 4, backgroundColor: i % 3 ? FIRE.hot : "#FFFFFF" }, a]} />;
}

function Streak({ i, t, launch, W, H }) {
  const s = STARS[i * 3];
  const len = 60 + (i % 4) * 46;
  const a = useAnimatedStyle(() => {
    const go = interpolate(launch.value, [0.14, 0.4], [0, 1], CL);
    const y = ((t.value * (1.1 + (i % 5) * 0.35) + s.y) % 1) * (H + len * 2) - len * 1.5;
    return { opacity: go * interpolate(launch.value, [0.62, 0.8], [0.75, 0], CL), transform: [{ translateY: y }, { scaleY: 0.2 + go }] };
  });
  return <Animated.View style={[{ position: "absolute", left: s.x * W, width: 2, height: len, borderRadius: 1, backgroundColor: "#DCE8FF" }, a]} />;
}

function RushingCloud({ i, launch, W, H }) {
  const w = W * (0.95 + (i % 3) * 0.35);
  const start = 0.46 + i * 0.038;
  const a = useAnimatedStyle(() => ({
    opacity: launch.value > start ? 1 : 0,
    transform: [{ translateY: interpolate(launch.value, [start, start + 0.3 - i * 0.012], [-w * 0.6, H + 40], CL) }],
  }));
  return (
    <Animated.View style={[{ position: "absolute", top: 0, left: ((i * 47) % 100) / 100 * W - w * 0.55 }, a]}>
      <Cloud width={w} opacity={0.96} />
    </Animated.View>
  );
}

function PartingCloud({ i, out, W, H }) {
  const left = i % 2 === 0;
  const w = W * 1.25;
  const a = useAnimatedStyle(() => ({
    opacity: interpolate(out.value, [0, 0.05, 0.75, 1], [0, 1, 0.9, 0], CL),
    transform: [{ translateX: (left ? -1 : 1) * out.value * W * 1.15 }, { scale: 1 + out.value * 0.5 }],
  }));
  return (
    <Animated.View style={[{ position: "absolute", top: (i / 6) * H - w * 0.18, [left ? "left" : "right"]: -W * 0.42 }, a]}>
      <Cloud width={w} opacity={1} />
    </Animated.View>
  );
}

function Pad({ W, G }) {
  return (
    <Svg width={W} height={G + 40} viewBox={`0 0 ${W} ${G + 40}`}>
      <Defs>
        <LinearGradient id="ls-g" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#26357A" /><Stop offset="1" stopColor="#0C1338" />
        </LinearGradient>
      </Defs>
      <Path d={`M0 34 Q ${W * 0.25} 2 ${W * 0.5} 26 T ${W} 20 L ${W} ${G + 40} L 0 ${G + 40} Z`} fill="#1A2659" />
      <Path d={`M0 58 Q ${W * 0.3} 34 ${W * 0.55} 44 T ${W} 50 L ${W} ${G + 40} L 0 ${G + 40} Z`} fill="url(#ls-g)" />
      <Ellipse cx={W / 2} cy="50" rx="96" ry="13" fill="#0A1030" />
      <Path d={`M ${W / 2 - 78} 40 L ${W / 2 + 78} 40 L ${W / 2 + 90} 54 L ${W / 2 - 90} 54 Z`} fill="#5B6BA8" />
      <Rect x={W / 2 - 78} y="36" width="156" height="6" rx="3" fill="#8FA2E0" />
    </Svg>
  );
}

export default function LaunchScene({ active, onHolding, onLift, onCovered, onDone }) {
  const { width: W, height: H } = useWindowDimensions();
  const reduce = useReducedMotion();
  const t = useClock(active);
  const hold = useSharedValue(0);
  const launch = useSharedValue(0);
  const out = useSharedValue(0);
  const idle = useSharedValue(0);
  const [count, setCount] = useState(0); // 3, 2, 1 while holding
  const [flying, setFlying] = useState(false);
  const rumble = useRef(null);
  const G = H * 0.27;
  const rocketH = ROCKET_W * ROCKET_RATIO;

  useEffect(() => {
    if (active && !reduce) idle.value = withRepeat(withTiming(1, { duration: 1700, easing: Easing.out(Easing.quad) }), -1);
    return () => cancelAnimation(idle);
  }, [active, reduce, idle]);

  const stopRumble = useCallback(() => { clearTimeout(rumble.current); rumble.current = null; }, []);
  useEffect(() => stopRumble, [stopRumble]);

  // Haptics are the engine: taps that get closer together and heavier.
  const startRumble = useCallback((from, ms, level) => {
    stopRumble();
    const t0 = Date.now();
    const beat = () => {
      const k = Math.min(1, (Date.now() - t0) / ms);
      const p = level ? level(k) : from + (1 - from) * k;
      if (p > 0.02) impact(p < 0.25 ? "Soft" : p < 0.5 ? "Light" : p < 0.78 ? "Medium" : "Heavy");
      if (k < 1) rumble.current = setTimeout(beat, 170 - 125 * Math.min(1, Math.max(0, p)));
    };
    beat();
  }, [stopRumble]);

  const finish = useCallback(() => { onDone?.(); }, [onDone]);
  const covered = useCallback(() => {
    onCovered?.();
    notify(true);
  }, [onCovered]);

  const lift = useCallback(() => {
    setFlying(true);
    setCount(0);
    onLift?.();
    startRumble(1, FLIGHT_MS * 0.75, (k) => 1 - k * 0.95);
    launch.value = withTiming(1, { duration: reduce ? 500 : FLIGHT_MS, easing: Easing.linear }, (ok) => {
      if (ok) out.value = withTiming(1, { duration: 950, easing: Easing.inOut(Easing.cubic) }, (done) => { if (done) runOnJS(finish)(); });
    });
  }, [finish, launch, onLift, out, reduce, startRumble]);

  const pressIn = () => {
    if (flying) return;
    onHolding?.(true);
    startRumble(hold.value, HOLD_MS * (1 - hold.value));
    hold.value = withTiming(1, { duration: HOLD_MS * (1 - hold.value), easing: Easing.linear }, (ok) => { if (ok) runOnJS(lift)(); });
  };
  const pressOut = () => {
    if (flying || hold.value >= 1) return;
    onHolding?.(false);
    stopRumble();
    hold.value = withTiming(0, { duration: 750, easing: Easing.out(Easing.quad) });
  };

  // VoiceOver can't hold, so a plain activation launches.
  const [reader, setReader] = useState(false);
  useEffect(() => { AccessibilityInfo.isScreenReaderEnabled().then(setReader).catch(() => {}); }, []);

  useAnimatedReaction(
    () => (hold.value < 0.04 || launch.value > 0 ? 0 : hold.value < 0.36 ? 3 : hold.value < 0.68 ? 2 : 1),
    (n, prev) => { if (n !== prev) runOnJS(setCount)(n); },
  );
  useAnimatedReaction(
    () => launch.value >= COVERED,
    (now, prev) => { if (now && prev === false) runOnJS(covered)(); },
  );

  const power = useDerivedValue(() => Math.pow(hold.value, 1.5) * interpolate(launch.value, [0, 0.08, 0.6, 0.75], [1, 1.7, 1.4, 2.1], CL));
  const smoke = useDerivedValue(() => Math.min(1, hold.value * 1.15));

  const world = useAnimatedStyle(() => {
    const lift01 = interpolate(launch.value, [0, 0.12, 0.6], [1, 1.5, 0], CL);
    const amp = reduce ? 0 : hold.value * hold.value * 10 * lift01;
    const k = t.value;
    return {
      transform: [
        { translateX: amp * (Math.sin(k * 71) * 0.6 + Math.sin(k * 113) * 0.4) },
        { translateY: amp * (Math.cos(k * 83) * 0.6 + Math.sin(k * 131) * 0.4) },
        { scale: 1 + hold.value * 0.07 - interpolate(launch.value, [0, 0.35], [0, 0.07], CL) },
      ],
    };
  });
  const ground = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(launch.value, [0.08, 0.2, 0.44], [0, H * 0.12, H * 1.25], CL) }],
  }));
  const rocket = useAnimatedStyle(() => {
    const amp = reduce ? 0 : hold.value * 2.6;
    const l = launch.value;
    const y = l < 0.24 ? -(l / 0.24) * (l / 0.24) * H * 0.13
      : l < 0.62 ? -H * (0.13 + 0.05 * Math.sin(((l - 0.24) / 0.38) * Math.PI))
      : -H * 0.13 - Math.pow((l - 0.62) / 0.24, 2.4) * H * 1.2;
    return {
      opacity: l > 0.92 ? 0 : 1,
      transform: [
        { translateX: amp * Math.sin(t.value * 97) },
        { translateY: y },
        { rotate: `${interpolate(l, [0.24, 0.45, 0.62], [0, 1, 0], CL) * Math.sin(t.value * 3) * 3}deg` },
        { scaleY: 1 + interpolate(l, [0.62, 0.8], [0, 0.18], CL) },
      ],
    };
  });
  const starField = useAnimatedStyle(() => ({
    opacity: interpolate(launch.value, [0.2, 0.55], [1, 0], CL),
    transform: [{ translateY: launch.value * H * 0.9 }],
  }));
  const daylight = useAnimatedStyle(() => ({ opacity: interpolate(launch.value, [0.3, 0.68], [0, 1], CL) }));
  const white = useAnimatedStyle(() => ({ opacity: interpolate(launch.value, [0.72, COVERED], [0, 1], CL) }));
  const glow = useAnimatedStyle(() => ({ opacity: Math.min(1, hold.value * 1.2) * interpolate(launch.value, [0.1, 0.35], [1, 0], CL), transform: [{ scale: 0.6 + hold.value * 1.35 + Math.sin(t.value * 53) * 0.05 }] }));
  // Firelight on everything, then a flash as the clamps let go.
  const heat = useAnimatedStyle(() => ({ opacity: hold.value * hold.value * (0.34 + 0.07 * Math.sin(t.value * 41)) * interpolate(launch.value, [0.1, 0.4], [1, 0], CL) }));
  const flash = useAnimatedStyle(() => ({ opacity: interpolate(launch.value, [0, 0.012, 0.13], [0, reduce ? 0 : 0.85, 0], CL) }));
  const scene = useAnimatedStyle(() => ({ opacity: out.value > 0 ? 0 : 1 }));

  const fill = useAnimatedStyle(() => ({ transform: [{ translateX: -(1 - hold.value) * (W - 48) }] }));
  const btn = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - Math.min(1, hold.value * 6) * 0.04 + hold.value * 0.05 }],
    shadowOpacity: 0.25 + hold.value * 0.7, shadowRadius: 14 + hold.value * 30,
  }));
  const halo = useAnimatedStyle(() => ({
    opacity: (1 - idle.value) * 0.6 * (hold.value > 0.01 ? 0 : 1),
    transform: [{ scaleX: 1 + idle.value * 0.09 }, { scaleY: 1 + idle.value * 0.42 }],
  }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={active ? "auto" : "none"}>
      <Animated.View style={[StyleSheet.absoluteFill, { overflow: "hidden", backgroundColor: "#0A1038" }, scene]}>
        <Animated.View style={[StyleSheet.absoluteFill, world]}>
          <Svg width={W + OVER * 2} height={H + OVER * 2} style={{ position: "absolute", left: -OVER, top: -OVER }}>
            <Defs>
              <LinearGradient id="ls-n" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#070B2A" /><Stop offset="0.55" stopColor="#16205F" /><Stop offset="0.82" stopColor="#5A3D8F" />
              </LinearGradient>
            </Defs>
            <Rect width={W + OVER * 2} height={H + OVER * 2} fill="url(#ls-n)" />
          </Svg>
          <Animated.View style={[StyleSheet.absoluteFill, starField]}><Stars width={W} height={H * 0.75} /></Animated.View>
          <Animated.View style={[{ position: "absolute", left: -OVER, top: -OVER }, daylight]}>
            <Svg width={W + OVER * 2} height={H + OVER * 2}>
              <Defs>
                <LinearGradient id="ls-d" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#2F74FF" /><Stop offset="1" stopColor="#A9D0FF" />
                </LinearGradient>
              </Defs>
              <Rect width={W + OVER * 2} height={H + OVER * 2} fill="url(#ls-d)" />
            </Svg>
          </Animated.View>
          {!reduce && flying && Array.from({ length: STREAKS }, (_, i) => <Streak key={i} i={i} t={t} launch={launch} W={W} H={H} />)}

          <Animated.View style={[{ position: "absolute", left: -OVER, bottom: -OVER }, ground]}>
            <Pad W={W + OVER * 2} G={G + OVER - 10} />
          </Animated.View>
          <Animated.View pointerEvents="none" style={[{ position: "absolute", left: W / 2 - 170, bottom: G - 180, width: 340, height: 340 }, glow]}>
            <Svg width={340} height={340}>
              <Defs>
                <RadialGradient id="ls-glow" cx="0.5" cy="0.5" r="0.5">
                  <Stop offset="0" stopColor="#FFD23F" stopOpacity="0.95" /><Stop offset="0.35" stopColor="#FF6A2B" stopOpacity="0.5" /><Stop offset="1" stopColor="#FF6A2B" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Circle cx="170" cy="170" r="170" fill="url(#ls-glow)" />
            </Svg>
          </Animated.View>

          <Animated.View style={[{ position: "absolute", left: W / 2 - ROCKET_W / 2, bottom: G - 26, width: ROCKET_W, height: rocketH }, rocket]}>
            <View style={{ position: "absolute", top: rocketH, left: 0, right: 0 }}><Flame width={ROCKET_W} power={power} t={t} /></View>
            <Rocket width={ROCKET_W} />
          </Animated.View>

          <Animated.View style={[{ position: "absolute", left: W / 2, bottom: G - 16, width: 0, height: 0 }, ground]}>
            {!reduce && Array.from({ length: EMBERS }, (_, i) => <Ember key={`e${i}`} i={i} t={t} power={hold} W={W} />)}
            {Array.from({ length: reduce ? 8 : PUFFS }, (_, i) => <Puff key={i} i={i} t={t} power={smoke} W={W} />)}
          </Animated.View>
          {!reduce && flying && Array.from({ length: 8 }, (_, i) => <RushingCloud key={i} i={i} launch={launch} W={W} H={H} />)}
        </Animated.View>

        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: FIRE.main }, heat]} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "#FFF3D6" }, flash]} />
        <View style={st.top} pointerEvents="none">
          {count > 0 ? (
            <Animated.Text key={count} entering={ZoomIn.springify().damping(11).stiffness(260)} exiting={FadeOut.duration(90)} style={st.count}>{count}</Animated.Text>
          ) : flying ? (
            <Animated.Text entering={ZoomIn.springify().damping(10).stiffness(240)} exiting={FadeOut} style={st.liftoff}>{tr("Liftoff")}</Animated.Text>
          ) : (
            <Animated.View entering={FadeIn.duration(350)} exiting={FadeOut.duration(120)}>
              <Text style={st.title}>{tr("Ready for launch")}</Text>
              <Text style={st.sub}>{tr("Hold the button and don't let go.")}</Text>
            </Animated.View>
          )}
        </View>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "#FFFFFF" }, white]} />
      </Animated.View>

      {/* Above everything, so the app appears between them. */}
      {flying && <View pointerEvents="none" style={StyleSheet.absoluteFill}>{Array.from({ length: 7 }, (_, i) => <PartingCloud key={i} i={i} out={out} W={W} H={H} />)}</View>}

      {!flying && (
        <Animated.View exiting={FadeOut.duration(180)} style={st.dock} pointerEvents="box-none">
          <Animated.View pointerEvents="none" style={[st.halo, halo]} />
          <Animated.View style={[st.shadow, btn]}>
            <Pressable
              onPressIn={pressIn} onPressOut={pressOut}
              onPress={reader ? () => { hold.value = 1; lift(); } : undefined}
              pressRetentionOffset={{ top: 300, bottom: 120, left: 120, right: 120 }}
              accessibilityRole="button" accessibilityLabel={tr("Hold to launch")}
              style={[st.button, count > 0 && { backgroundColor: "#26357A" }]}
            >
              <Animated.View style={[st.fill, fill]} />
              <Text style={[st.label, count > 0 && { color: "#FFFFFF" }]}>{count > 0 ? tr("Keep holding") : tr("Hold to launch")}</Text>
            </Pressable>
          </Animated.View>
        </Animated.View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  top: { position: "absolute", top: "12%", left: 24, right: 24, height: 170, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: FF.display, fontSize: 38, lineHeight: 44, letterSpacing: -1, color: "#FFFFFF", textAlign: "center" },
  sub: { fontFamily: FF.body, fontSize: 17, color: "rgba(255,255,255,0.78)", textAlign: "center", marginTop: 10 },
  count: { fontFamily: FF.mark, fontSize: 132, lineHeight: 160, color: "#FFFFFF" },
  liftoff: { fontFamily: FF.mark, fontSize: 46, lineHeight: 60, color: "#FFFFFF", textAlign: "center" },
  dock: { position: "absolute", left: 24, right: 24, bottom: 52 },
  halo: { ...StyleSheet.absoluteFillObject, borderRadius: 40, borderWidth: 2, borderColor: "#FFFFFF" },
  shadow: { shadowColor: FIRE.main, shadowOffset: { width: 0, height: 0 } },
  button: { height: 80, borderRadius: 40, overflow: "hidden", backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  fill: { ...StyleSheet.absoluteFillObject, backgroundColor: FIRE.deep },
  label: { fontFamily: FF.display, fontSize: 20, color: "#0E1B3D", letterSpacing: -0.2 },
});
