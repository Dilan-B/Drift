/**
 * SunRing.jsx
 * A progress ring with the sun travelling round it. `progress` (0..1) and `t`
 * (seconds, from useClock) are shared values.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedProps, useAnimatedStyle } from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import { Sun } from "./Sky";
import { FIRE } from "./theme";

const ACircle = Animated.createAnimatedComponent(Circle);

export default function SunRing({ size, progress, t, children, sun = 40, stroke = 9, color = FIRE.hot, track = "rgba(143,180,255,0.18)" }) {
  const glow = sun * 2.1;
  const box = size + glow, c = box / 2, r = size / 2, len = 2 * Math.PI * r;
  const arc = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - Math.min(1, Math.max(0, progress.value))) }));
  const orbit = useAnimatedStyle(() => ({ transform: [{ rotate: `${progress.value * 360}deg` }] }));
  const breathe = useAnimatedStyle(() => ({ transform: [{ scale: 1 + Math.sin(t.value * 1.6) * 0.04 }] }));
  return (
    <View style={{ width: box, height: box, alignItems: "center", justifyContent: "center" }}>
      <Svg width={box} height={box} style={StyleSheet.absoluteFill}>
        <Circle cx={c} cy={c} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <ACircle cx={c} cy={c} r={r} stroke={color} strokeWidth={stroke} strokeLinecap="round" fill="none"
          strokeDasharray={`${len} ${len}`} animatedProps={arc} transform={`rotate(-90 ${c} ${c})`} />
      </Svg>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center" }, orbit]}>
        <Animated.View style={[{ position: "absolute", top: c - r - glow / 2 }, breathe]}><Sun size={sun} /></Animated.View>
      </Animated.View>
      {children}
    </View>
  );
}
