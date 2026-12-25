/**
 * RocketArt.jsx
 * Drift's rocket, with the seedling riding in the window. Drawn in a 120×210
 * box; the flame is separate so it can flicker, stretch and burn on its own.
 */
import React from "react";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";

export const ROCKET_RATIO = 210 / 120;

export default function Rocket({ width = 120 }) {
  return (
    <Svg width={width} height={width * ROCKET_RATIO} viewBox="0 0 120 210">
      <Defs>
        <LinearGradient id="rk-body" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#FFFFFF" /><Stop offset="0.55" stopColor="#F1F5FF" /><Stop offset="1" stopColor="#B9C8F2" />
        </LinearGradient>
        <LinearGradient id="rk-nose" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#FF8A4C" /><Stop offset="1" stopColor="#E8431A" />
        </LinearGradient>
        <LinearGradient id="rk-fin" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#4C74F5" /><Stop offset="1" stopColor="#1B3BC0" />
        </LinearGradient>
        <RadialGradient id="rk-glass" cx="0.35" cy="0.3" r="0.9">
          <Stop offset="0" stopColor="#CFE4FF" /><Stop offset="1" stopColor="#5E92F5" />
        </RadialGradient>
      </Defs>
      {/* fins */}
      <Path d="M31 118 C 12 130, 5 152, 8 184 C 18 172, 28 167, 38 166 Z" fill="url(#rk-fin)" />
      <Path d="M89 118 C 108 130, 115 152, 112 184 C 102 172, 92 167, 82 166 Z" fill="url(#rk-fin)" />
      {/* nozzle */}
      <Path d="M44 170 L76 170 L82 190 L38 190 Z" fill="#33416F" />
      <Path d="M38 186 L82 186 L83 191 L37 191 Z" fill="#1C274D" />
      {/* body */}
      <Path d="M60 4 C 88 32, 97 74, 91 122 C 89 142, 84 160, 78 174 L42 174 C 36 160, 31 142, 29 122 C 23 74, 32 32, 60 4 Z" fill="url(#rk-body)" />
      <Path d="M60 4 C 74 18, 83.500 35, 88 55 C 70 63, 50 63, 32 55 C 36.500 35, 46 18, 60 4 Z" fill="url(#rk-nose)" />
      <Path d="M31 134 C 50 142, 70 142, 89 134 L87.500 144 C 69 152, 51 152, 32.500 144 Z" fill="#2450F0" />
      <Path d="M44 30 C 38 42, 35 60, 35 82" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="5" strokeLinecap="round" fill="none" />
      {/* window */}
      <Circle cx="60" cy="94" r="23" fill="#33416F" />
      <Circle cx="60" cy="94" r="18" fill="url(#rk-glass)" />
      <G>
        <Path d="M60 110 L60 95" stroke="#1D7A4D" strokeWidth="3" strokeLinecap="round" />
        <Path d="M60 98 C 62 88, 68 85, 74 85 C 73 93, 68 98, 60 98 Z" fill="#2FC67D" />
        <Path d="M60 101 C 58 93, 53 90, 47 90 C 48 97, 53 101, 60 101 Z" fill="#1FA766" />
      </G>
      <Ellipse cx="52" cy="85" rx="5" ry="3" fill="#FFFFFF" fillOpacity="0.8" transform="rotate(-35 52 85)" />
      {/* centre fin */}
      <Path d="M60 146 C 65 156, 65 176, 60 192 C 55 176, 55 156, 60 146 Z" fill="#4C74F5" />
    </Svg>
  );
}

/** `power` 0..~2 sets the length, `t` (seconds) the flicker. */
export function Flame({ width = 120, power, t }) {
  const w = width * 0.5, h = width * 0.95;
  const a = useAnimatedStyle(() => {
    const flick = 1 + 0.1 * Math.sin(t.value * 47) + 0.07 * Math.sin(t.value * 83);
    const p = power.value;
    const sy = Math.max(0.001, p * flick);
    return {
      opacity: Math.min(1, p * 5),
      // scaled from the nozzle, not from the middle
      transform: [{ translateY: (h * (sy - 1)) / 2 }, { scaleY: sy }, { scaleX: Math.min(1.25, 0.6 + p * 0.45) * (2 - flick) }],
    };
  });
  return (
    <Animated.View style={[{ width: w, height: h, alignSelf: "center", marginTop: -width * 0.17, zIndex: -1 }, a]}>
      <Svg width={w} height={h} viewBox="0 0 60 114">
        <Path d="M8 0 C -6 40, 14 74, 30 114 C 46 74, 66 40, 52 0 Z" fill="#FF6A2B" />
        <Path d="M15 0 C 6 32, 19 58, 30 88 C 41 58, 54 32, 45 0 Z" fill="#FFB020" />
        <Path d="M22 0 C 17 22, 24 40, 30 58 C 36 40, 43 22, 38 0 Z" fill="#FFF6D6" />
      </Svg>
    </Animated.View>
  );
}
