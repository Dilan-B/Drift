/**
 * WelcomeSky.jsx
 * Behind the first screen: the rocket already in flight, clouds and stars
 * streaming past it.
 */
import React, { useEffect } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useClock } from "./Motion";
import Rocket, { Flame, ROCKET_RATIO } from "./RocketArt";
import { Cloud, Stars, STARS } from "./Sky";

const ROCKET_W = 116;

function Streak({ i, t, W, H }) {
  const s = STARS[i * 4], len = 46 + (i % 4) * 34;
  const a = useAnimatedStyle(() => {
    const y = ((t.value * (0.34 + (i % 5) * 0.09) + s.y) % 1) * (H + len * 2) - len;
    // gone before they reach the words
    return { opacity: (0.22 + (i % 3) * 0.12) * Math.min(1, Math.max(0, (H * 0.5 - y) / (H * 0.15))), transform: [{ translateY: y }] };
  });
  return <Animated.View style={[{ position: "absolute", left: s.x * W, width: 2, height: len, borderRadius: 1, backgroundColor: "#DCE8FF" }, a]} />;
}

function PassingCloud({ i, t, W, H }) {
  const w = W * [0.62, 0.5, 0.8, 0.44][i];
  const a = useAnimatedStyle(() => ({
    transform: [{ translateY: ((t.value * [0.075, 0.1, 0.06, 0.088][i] + [0.1, 0.62, 0.42, 0.86][i]) % 1) * (H + w) - w * 0.5 }],
  }));
  return (
    <Animated.View style={[{ position: "absolute", top: 0, left: [-0.24, 0.68, 0.46, -0.1][i] * W }, a]}>
      <Cloud width={w} opacity={[0.2, 0.16, 0.12, 0.14][i]} />
    </Animated.View>
  );
}

export default function WelcomeSky() {
  const { width: W, height: H } = useWindowDimensions();
  const reduce = useReducedMotion();
  const t = useClock(!reduce);
  const power = useSharedValue(0.8);
  const enter = useSharedValue(reduce ? 1 : 0);
  useEffect(() => { enter.value = withDelay(150, withSpring(1, { damping: 13, stiffness: 42, mass: 1.2 })); }, [enter]);
  const ship = useAnimatedStyle(() => ({
    transform: [
      { translateY: (1 - enter.value) * H * 0.7 + Math.sin(t.value * 1.7) * 9 },
      { translateX: Math.sin(t.value * 1.1) * 5 },
      { rotate: `${8 + Math.sin(t.value * 0.9) * 2.5}deg` },
    ],
  }));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="wl-sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#0A0F38" /><Stop offset="0.42" stopColor="#24318F" />
            <Stop offset="0.74" stopColor="#8A3F86" /><Stop offset="1" stopColor="#E2603F" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#wl-sky)" />
      </Svg>
      <View style={StyleSheet.absoluteFill}><Stars width={W} height={H * 0.6} /></View>
      {!reduce && Array.from({ length: 12 }, (_, i) => <Streak key={i} i={i} t={t} W={W} H={H} />)}
      {[0, 1, 2, 3].map((i) => <PassingCloud key={i} i={i} t={t} W={W} H={H} />)}
      <Animated.View style={[{ position: "absolute", left: W / 2 - ROCKET_W / 2, top: H * 0.31 - (ROCKET_W * ROCKET_RATIO) / 2 }, ship]}>
        <Rocket width={ROCKET_W} />
        <Flame width={ROCKET_W} power={power} t={t} />
      </Animated.View>
    </View>
  );
}
