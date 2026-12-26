/**
 * Sky.jsx
 * The sky the app lives in. The sun (a moon in dark mode) is your screen time:
 *   locked  before the day is planned: just before sunrise
 *   open    you have time: `level` (0..1) sets how high the sun sits
 *   empty   none left: the sun has set
 */
import React, { memo, useEffect } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { glide } from "./Arrival";

const SKIES = {
  light: {
    canvas: "#F3F7FE",
    locked: ["#A9C8FA", "#CFF0DF"],
    open:   ["#8CC0FF", "#CFE5FF"],
    empty:  ["#86CDB6", "#DBF3E6"],
  },
  dark: {
    canvas: "#070B1F",
    locked: ["#12295E", "#0F3A40"],
    open:   ["#16419A", "#10245C"],
    empty:  ["#0F3F3B", "#0C2230"],
  },
};

/** A vertical wash that settles into the canvas colour. */
export const Wash = memo(function Wash({ id, colors, canvas, stop = 0.62 }) {
  return (
    <Svg width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors[0]} />
          <Stop offset={stop * 0.55} stopColor={colors[1]} />
          <Stop offset={stop} stopColor={canvas} />
          <Stop offset="1" stopColor={canvas} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
});

function Fading({ show, children }) {
  const o = useSharedValue(show ? 1 : 0);
  useEffect(() => { o.value = withTiming(show ? 1 : 0, { duration: 1400, easing: Easing.inOut(Easing.cubic) }); }, [show, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[StyleSheet.absoluteFill, a]}>{children}</Animated.View>;
}

export const Sun = memo(function Sun({ size = 132, moon }) {
  const r = size * 2.1;
  return (
    <Svg width={r} height={r} viewBox="0 0 210 210">
      <Defs>
        <RadialGradient id={moon ? "glow-m" : "glow-s"} cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0.3" stopColor={moon ? "#C9D8FF" : "#FFE27A"} stopOpacity={moon ? 0.4 : 0.85} />
          <Stop offset="1" stopColor={moon ? "#8FB4FF" : "#FFE9B0"} stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id={moon ? "disc-m" : "disc-s"} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={moon ? "#FFFFFF" : "#FFDF57"} />
          <Stop offset="1" stopColor={moon ? "#C4D2FA" : "#FFB31F"} />
        </LinearGradient>
      </Defs>
      <Circle cx="105" cy="105" r="105" fill={`url(#${moon ? "glow-m" : "glow-s"})`} />
      <Circle cx="105" cy="105" r="50" fill={`url(#${moon ? "disc-m" : "disc-s"})`} />
      {moon && (
        <G fill="#A9BAEE" fillOpacity="0.55">
          <Circle cx="88" cy="90" r="10" /><Circle cx="122" cy="112" r="14" /><Circle cx="98" cy="130" r="6" />
        </G>
      )}
    </Svg>
  );
});

export const Cloud = memo(function Cloud({ width = 140, color = "#FFFFFF", opacity = 0.85 }) {
  return (
    <Svg width={width} height={width * 0.5} viewBox="0 0 140 70">
      <Path fill={color} fillOpacity={opacity} d="M26 66 C 8 66, 4 42, 24 39 C 24 20, 50 12, 61 27 C 70 6, 104 10, 106 35 C 130 32, 138 66, 114 66 Z" />
    </Svg>
  );
});

const DriftingCloud = memo(function DriftingCloud({ top, width, from, seconds, opacity, color, moving }) {
  const { width: W } = useWindowDimensions();
  const x = useSharedValue(from * W);
  useEffect(() => {
    if (!moving) return;
    const span = W + width * 2;
    x.value = withSequence(
      withTiming(W + width, { duration: seconds * 1000 * ((W + width - x.value) / span), easing: Easing.linear }),
      withTiming(-width, { duration: 0 }),
      withRepeat(withTiming(W + width, { duration: seconds * 1000, easing: Easing.linear }), -1, false),
    );
    return () => cancelAnimation(x); // stays put while nobody can see it
  }, [W, moving]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return <Animated.View style={[{ position: "absolute", top }, a]}><Cloud width={width} opacity={opacity} color={color} /></Animated.View>;
});

// Fixed positions, so the stars don't jump between renders.
export const STARS = Array.from({ length: 64 }, (_, i) => ({
  x: ((i * 61.8) % 100) / 100, y: ((i * 37.7 + (i % 7) * 11) % 100) / 100, r: 0.7 + (i % 4) * 0.45, o: 0.35 + (i % 5) * 0.15,
}));

export const Stars = memo(function Stars({ width, height, count = 64 }) {
  return (
    <Svg width={width} height={height}>
      {STARS.slice(0, count).map((s, i) => <Circle key={i} cx={s.x * width} cy={s.y * height} r={s.r} fill="#FFFFFF" fillOpacity={s.o} />)}
    </Svg>
  );
});

/** `arrive`: see Arrival.jsx. On the way in, the sun rises in the doorway first. */
function Sky({ mood = "open", level = 1, dark, still, arrive }) {
  const { width: W, height: H } = useWindowDimensions();
  const sky = SKIES[dark ? "dark" : "light"];
  const reduce = useReducedMotion();
  const moving = !still && !reduce;

  // Up: near the top of the hero. Down: tucked behind the sheet.
  const up = H * 0.085, down = H * 0.47;
  const y = useSharedValue(down);
  useEffect(() => {
    const to = mood === "open" ? up + (1 - Math.min(1, Math.max(0, level))) * (H * 0.17) : down;
    y.value = reduce ? to : withSpring(to, { damping: 14, stiffness: 32, mass: 1.5, overshootClamping: true });
  }, [mood, level, up, down, reduce, H, y]);
  const breathe = useSharedValue(1);
  useEffect(() => {
    if (!moving) return;
    breathe.value = withRepeat(withTiming(1.06, { duration: 3200, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(breathe);
  }, [moving, breathe]);
  const side = dark ? -112 : -52, r = 132 * 2.1;
  const sun = useAnimatedStyle(() => {
    const p = arrive.value, k = glide(p, 0.56, 0.97);
    const doorX = W * 0.54 - (W - side - r / 2), doorY = H * (0.42 - 0.085 * glide(p, 0, 0.5)) - r / 2;
    return { transform: [{ translateX: doorX * (1 - k) }, { translateY: doorY + (y.value - doorY) * k }, { scale: breathe.value }] };
  });

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: sky.canvas, overflow: "hidden" }]}>
      {["locked", "open", "empty"].map((m) => (
        <Fading key={m} show={mood === m}><Wash id={`${dark ? "d" : "l"}-${m}`} colors={sky[m]} canvas={sky.canvas} /></Fading>
      ))}
      {dark && <View style={StyleSheet.absoluteFill}><Stars width={W} height={H * 0.5} count={44} /></View>}
      {/* The moon sits further out, so white digits never run into it. */}
      <Animated.View style={[{ position: "absolute", right: side, top: 0 }, sun]}><Sun moon={dark} /></Animated.View>
      <DriftingCloud moving={moving} top={H * 0.13} width={120} from={0.52} seconds={95} opacity={dark ? 0.08 : 0.8} color="#FFFFFF" />
      <DriftingCloud moving={moving} top={H * 0.235} width={170} from={-0.12} seconds={70} opacity={dark ? 0.06 : 0.6} color="#FFFFFF" />
      <DriftingCloud moving={moving} top={H * 0.32} width={96} from={0.7} seconds={120} opacity={dark ? 0.06 : 0.7} color="#FFFFFF" />
    </View>
  );
}

export default memo(Sky);
