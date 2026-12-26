/**
 * Motion.jsx
 * Shared motion, on Reanimated so it runs on the UI thread and stays smooth
 * while JS is busy. (Anim.jsx is the older toolkit, on RN's Animated.)
 *
 *  Press        a button that sinks under your finger, with a tap you can feel
 *  RollingTime  a clock whose digits roll like an odometer
 *  FastClock    a countdown in fast forward, driven by a shared value
 *  Burst        one-shot confetti; bump `fire` to play it
 *  rise(i)      entrance for the i-th item in a list: slides up a little
 *  settle(i)    entrance for something in place: fades in, no bounce
 *
 * Nothing overshoots: bouncy entrances were cut on 2026-12-24 as too much.
 *  useClock     seconds since mount, as a shared value
 */
import React, { memo, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  Easing, FadeInDown, Keyframe, useAnimatedStyle, useFrameCallback, useReducedMotion,
  useSharedValue, withDelay, withSpring, withTiming,
} from "react-native-reanimated";
import { FF } from "./theme";
import { impact } from "./haptics";

export const SPRING = { damping: 25, stiffness: 190, mass: 0.8, overshootClamping: true };
const out = Easing.out(Easing.cubic);
export const rise = (i = 0) => FadeInDown.delay(Math.min(i, 8) * 35).duration(240).easing(out);
export const settle = (i = 0) => new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.95 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: out },
}).duration(240).delay(Math.min(i, 8) * 35);

const APress = Animated.createAnimatedComponent(Pressable);

export function Press({ children, onPress, style, disabled, haptic = "Light", to = 0.95, ...rest }) {
  const p = useSharedValue(0);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: 1 - p.value * (1 - to) }] }));
  return (
    <APress
      accessibilityRole="button"
      disabled={disabled}
      onPressIn={() => { p.value = withTiming(1, { duration: 80 }); if (haptic) impact(haptic); }}
      onPressOut={() => { p.value = withTiming(0, { duration: 160 }); }}
      onPress={onPress}
      style={[style, a]}
      {...rest}
    >
      {children}
    </APress>
  );
}

export function useClock(running = true) {
  const t = useSharedValue(0);
  const cb = useFrameCallback((f) => {
    // Capped, so coming back from the background doesn't jump everything.
    t.value += Math.min(f.timeSincePreviousFrame ?? 16, 48) / 1000;
  }, running);
  useEffect(() => { cb.setActive(running); }, [running, cb]);
  return t;
}

// ── RollingTime ──────────────────────────────────────────────
const DIGITS = "0123456789".split("");
const DIGIT_W = 0.94; // the widest digit, in ems: ticking clocks must not wobble
const NATURAL = [0.925, 0.52, 0.835, 0.839, 0.861, 0.807, 0.857, 0.753, 0.892, 0.857]; // Unbounded Bold advances

const Digit = memo(function Digit({ value, size, color, order, tight }) {
  const h = Math.round(size * 1.24);
  const reduce = useReducedMotion();
  const y = useSharedValue(value);
  useEffect(() => {
    y.value = reduce ? value : withDelay(order * 35, withSpring(value, { damping: 19, stiffness: 120, mass: 0.7, overshootClamping: true }));
  }, [value, reduce, order, y]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: -y.value * h }] }));
  const col = size * DIGIT_W;
  const w = useSharedValue(tight ? NATURAL[value] * size : col);
  useEffect(() => { w.value = withTiming(tight ? NATURAL[value] * size : col, { duration: reduce ? 0 : 260 }); }, [tight, value, size, col, reduce, w]);
  const box = useAnimatedStyle(() => ({ width: w.value }));
  return (
    <Animated.View style={[{ height: h, overflow: "hidden", alignItems: "center" }, box]}>
      <Animated.View style={[{ width: col }, a]}>
        {DIGITS.map((d) => (
          <Text key={d} allowFontScaling={false}
            style={{ height: h, lineHeight: h, fontSize: size, fontFamily: FF.num, color, textAlign: "center" }}>{d}</Text>
        ))}
      </Animated.View>
    </Animated.View>
  );
});

export const clockText = (seconds) => {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), p = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`;
};

/** `tight`: natural digit spacing, for a time that isn't ticking. */
export const RollingTime = memo(function RollingTime({ seconds, size = 64, color, tight }) {
  const text = clockText(seconds);
  const fs = text.length > 5 ? size * 0.7 : size;
  const chars = text.split("");
  return (
    <View accessible accessibilityLabel={text} style={{ flexDirection: "row", alignItems: "center" }}>
      {chars.map((c, i) => {
        const fromEnd = chars.length - i; // stable keys: seconds stay seconds when an hour appears
        return c === ":"
          ? <Text key={`c${fromEnd}`} allowFontScaling={false} style={{ fontSize: fs * 0.86, fontFamily: FF.num, color, width: fs * 0.36, textAlign: "center", marginTop: -fs * 0.1 }}>:</Text>
          : <Digit key={`d${fromEnd}`} value={Number(c)} size={fs} color={color} order={fromEnd} tight={tight} />;
      })}
    </View>
  );
});

/** One column of FastClock. `at(seconds)` says which digit, and how far to the next. */
function Reel({ left, speed, at, size, color }) {
  const h = Math.round(size * 1.24);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: -at(left.value, speed.value * 0.45) * h }] }));
  return (
    <View style={{ height: h, width: size * DIGIT_W, overflow: "hidden" }}>
      <Animated.View style={a}>
        {[...DIGITS, "0"].map((d, i) => (
          <Text key={i} allowFontScaling={false} style={{ height: h, lineHeight: h, fontSize: size, fontFamily: FF.num, color, textAlign: "center" }}>{d}</Text>
        ))}
      </Animated.View>
    </View>
  );
}
// The minute rolls over during the first `w` of it (0 = snaps).
const minutes = (s, w) => { "worklet"; const m = s / 60, f = m - Math.floor(m); return [Math.floor(m), w > 0 ? Math.max(0, (f - 1 + w) / w) : 0]; };
const M10 = (s, w) => { "worklet"; const [m, r] = minutes(s, w); return Math.floor(m / 10) + (m % 10 === 9 ? r : 0); };
const M1 = (s, w) => { "worklet"; const [m, r] = minutes(s, w); return (m % 10) + r; };
const S10 = (s) => { "worklet"; return Math.floor((s % 60) / 10); };
const S1 = (s) => { "worklet"; return Math.floor(s % 10); };

/**
 * mm:ss sped up. `left` (seconds) and `speed` (0..1) are shared values, so it
 * moves every frame without React. The faster it runs, the longer minutes roll.
 */
export const FastClock = memo(function FastClock({ left, speed, size = 44, color }) {
  const reel = { left, speed, size, color };
  return (
    <View accessible={false} style={{ flexDirection: "row", alignItems: "center" }}>
      <Reel {...reel} at={M10} /><Reel {...reel} at={M1} />
      <Text allowFontScaling={false} style={{ fontSize: size * 0.86, fontFamily: FF.num, color, width: size * 0.36, textAlign: "center", marginTop: -size * 0.1 }}>:</Text>
      <Reel {...reel} at={S10} /><Reel {...reel} at={S1} />
    </View>
  );
});

// ── Burst ────────────────────────────────────────────────────
const COLORS = ["#FFD23F", "#2EC27E", "#2450F0", "#8FB4FF", "#FFFFFF"];

function Bit({ i, n, p, radius }) {
  const angle = (i / n) * Math.PI * 2 + (i % 3) * 0.23;
  const far = radius * (0.55 + ((i * 37) % 45) / 100);
  const a = useAnimatedStyle(() => {
    const v = p.value;
    return {
      opacity: v <= 0 || v >= 1 ? 0 : 1 - Math.max(0, v - 0.55) / 0.45,
      transform: [
        { translateX: Math.cos(angle) * far * v },
        { translateY: Math.sin(angle) * far * v + 90 * v * v },
        { rotate: `${v * 540 * (i % 2 ? 1 : -1)}deg` },
        { scale: 1 - v * 0.4 },
      ],
    };
  });
  const long = i % 3 === 0;
  return <Animated.View style={[{ position: "absolute", width: long ? 6 : 10, height: long ? 18 : 10, borderRadius: long ? 3 : 5, backgroundColor: COLORS[i % COLORS.length] }, a]} />;
}

/** Centre it with an absolutely positioned parent. */
export function Burst({ fire, count = 26, radius = 190 }) {
  const p = useSharedValue(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!fire || reduce) return;
    p.value = 0;
    p.value = withTiming(1, { duration: 1250, easing: Easing.out(Easing.cubic) });
  }, [fire, reduce, p]);
  return (
    <View pointerEvents="none" style={{ width: 0, height: 0, alignItems: "center", justifyContent: "center" }}>
      {Array.from({ length: count }, (_, i) => <Bit key={i} i={i} n={count} p={p} radius={radius} />)}
    </View>
  );
}
