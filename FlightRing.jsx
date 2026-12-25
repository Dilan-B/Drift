/**
 * FlightRing.jsx
 * A progress ring with the rocket flying round it. `progress` (0..1) and `t`
 * (seconds, from useClock) are shared values.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedProps, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import Rocket, { Flame } from "./RocketArt";

const ACircle = Animated.createAnimatedComponent(Circle);

export default function FlightRing({ size, progress, t, children, rocket = 34, stroke = 9, color = "#FF6A2B", track = "rgba(143,180,255,0.18)" }) {
  const box = size + rocket * 1.6, c = box / 2, r = size / 2, len = 2 * Math.PI * r;
  const thrust = useSharedValue(0.8);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - Math.min(1, Math.max(0, progress.value))) }));
  const orbit = useAnimatedStyle(() => ({ transform: [{ rotate: `${progress.value * 360 + Math.sin(t.value * 1.7) * 0.6}deg` }] }));
  return (
    <View style={{ width: box, height: box, alignItems: "center", justifyContent: "center" }}>
      <Svg width={box} height={box} style={StyleSheet.absoluteFill}>
        <Circle cx={c} cy={c} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <ACircle cx={c} cy={c} r={r} stroke={color} strokeWidth={stroke} strokeLinecap="round" fill="none"
          strokeDasharray={`${len} ${len}`} animatedProps={arc} transform={`rotate(-90 ${c} ${c})`} />
      </Svg>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center" }, orbit]}>
        <View style={{ position: "absolute", top: c - r - (rocket * 1.75) / 2, transform: [{ rotate: "90deg" }] }}>
          <Rocket width={rocket} />
          <View style={{ position: "absolute", top: rocket * 1.75, left: 0, right: 0, height: 0, overflow: "visible" }}>
            <Flame width={rocket} power={thrust} t={t} />
          </View>
        </View>
      </Animated.View>
      {children}
    </View>
  );
}
