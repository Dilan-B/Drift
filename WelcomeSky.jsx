/**
 * WelcomeSky.jsx
 * Behind the first screen: the sun coming up over the hills, clouds going by.
 */
import React, { useEffect } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { useClock } from "./Motion";
import { useOpened } from "./Opening";
import { Landscape } from "./Land";
import { Cloud } from "./Sky";

function PassingCloud({ i, t, W, H }) {
  const w = W * [0.44, 0.34, 0.52][i];
  const a = useAnimatedStyle(() => ({
    transform: [{ translateX: ((t.value * [0.012, 0.018, 0.009][i] + [0.18, 0.72, 0.5][i]) % 1) * (W + w * 2) - w }],
  }));
  return <Animated.View style={[{ position: "absolute", top: H * [0.2, 0.29, 0.13][i] }, a]}><Cloud width={w} opacity={[0.3, 0.4, 0.18][i]} /></Animated.View>;
}

export default function WelcomeSky() {
  const { width: W, height: H } = useWindowDimensions();
  const reduce = useReducedMotion();
  const t = useClock(!reduce);
  const sunY = useSharedValue(reduce ? 1 : 0);
  const opened = useOpened();
  useEffect(() => { if (opened) sunY.value = withDelay(150, withTiming(1, { duration: 2600, easing: Easing.out(Easing.cubic) })); }, [opened, sunY]);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      <Landscape W={W} H={H} tone="dawn" sunY={sunY} still />
      {[0, 1, 2].map((i) => <PassingCloud key={i} i={i} t={t} W={W} H={H} />)}
    </View>
  );
}
