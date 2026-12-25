/**
 * Arrival.jsx
 * Coming through the tour's door (DoorScene.jsx) into the app. There is no cut:
 * what you see through the door IS the app, with its interface out of the way.
 * One shared value, `arrive`, runs the whole thing:
 *   0          at the closed door
 *   COMMIT     the door is open; from here it carries on without your finger
 *   1          the app as normal (and its resting value at all other times)
 *
 *   useArrival  styles for the app's own layers
 *   Ground      the land and path in front of Today's hills, until the sheet covers them
 */
import React, { useRef } from "react";
import { useWindowDimensions } from "react-native";
import { Extrapolation, interpolate, useAnimatedStyle } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

export const COMMIT = 0.5;
export const ARRIVE_MS = 3800;
const CL = Extrapolation.CLAMP;

/** 0..1 across [a, b], easing in and out. */
export const glide = (p, a, b) => {
  "worklet";
  const k = Math.min(1, Math.max(0, (p - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
/** The same, arriving gently. */
const land = (p, a, b) => {
  "worklet";
  const k = Math.min(1, Math.max(0, (p - a) / (b - a)));
  return 1 - Math.pow(1 - k, 3);
};

export function useArrival(arrive) {
  const { height: H } = useWindowDimensions();
  const world = useAnimatedStyle(() => ({ transform: [{ scale: 1.14 - 0.14 * glide(arrive.value, 0.1, 1) }] }));
  const header = useAnimatedStyle(() => ({ opacity: interpolate(arrive.value, [0.76, 0.94], [0, 1], CL) }));
  const hero = useAnimatedStyle(() => {
    const k = land(arrive.value, 0.74, 1);
    return { opacity: k, transform: [{ translateY: (1 - k) * 22 }] };
  });
  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - land(arrive.value, 0.66, 1)) * H * 0.62 }] }));
  const dock = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - land(arrive.value, 0.74, 1)) * 170 }] }));
  // One object for good: a new one each render would redraw all of Today.
  return useRef({ world, header, hero, sheet, dock }).current;
}

// Near-hill colours from Land.jsx's Hills, running down to your feet.
const LAND = {
  day:   { ground: ["#2F9468", "#1F7A58"], path: ["#FFFBE8", "#FFE9A8", "#8CCB8F"] },
  dawn:  { ground: ["#1F7A5A", "#14604A"], path: ["#FFFBE8", "#FFE9A8", "#7DBE92"] },
  dusk:  { ground: ["#22664F", "#174D40"], path: ["#FFF3CF", "#EBD79A", "#5E9C80"] },
  night: { ground: ["#0F3A46", "#0A2833"], path: ["#DCE8FF", "#8FB0D8", "#2B5F6E"] },
};

/** Sits over the hills: `hills` is their height, and the path starts at their crest. */
export function Ground({ mood, dark, hills }) {
  const { width: W, height: H } = useWindowDimensions();
  const c = LAND[dark ? "night" : { locked: "dawn", open: "day", empty: "dusk" }[mood]];
  const crest = hills * 0.735, h = H * 0.75;
  return (
    <Svg width={W} height={h} style={{ position: "absolute", left: 0, top: crest }}>
      <Defs>
        <LinearGradient id="gr-l" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={c.ground[0]} /><Stop offset="0.7" stopColor={c.ground[1]} /></LinearGradient>
        <LinearGradient id="gr-p" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={c.path[0]} /><Stop offset="0.4" stopColor={c.path[1]} /><Stop offset="1" stopColor={c.path[2]} /></LinearGradient>
      </Defs>
      <Rect x="0" y={hills - crest - 1} width={W} height={h} fill="url(#gr-l)" />
      <Path transform={`scale(${W / 400} ${h / 400})`} fill="url(#gr-p)"
        d="M212 0 C 262 12, 262 28, 214 42 C 150 60, 128 84, 196 116 C 286 158, 250 236, 40 400 L 330 400 C 372 256, 372 156, 262 108 C 214 86, 218 70, 262 52 C 310 32, 292 8, 222 0 Z" />
    </Svg>
  );
}
