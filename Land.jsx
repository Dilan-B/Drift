/**
 * Land.jsx
 * The ground under Drift's sky: hills, a winding path, and the door you go
 * through to get there. The door, path and sun come from the original icon.
 *   Hills      a strip of hills, for the bottom of a sky
 *   Landscape  the full-screen view: sky, sun, hills and path
 *   Door       a small open door; `open` (shared value, 0..1) swings it
 */
import React, { memo } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { Cloud, Stars, Sun } from "./Sky";
import { FIRE } from "./theme";

// far, middle, near
const HILLS = {
  day:    ["#A8D8B9", "#5DB887", "#2F9468"],
  dawn:   ["#8FCBB9", "#46A583", "#1F7A5A"],
  dusk:   ["#7FB8A8", "#47907A", "#22664F"],
  night:  ["#1C5468", "#174A58", "#0F3A46"],
};

/** `mood` is the Sky's: locked, open or empty. */
export const Hills = memo(function Hills({ mood = "open", dark, height = 96 }) {
  const c = HILLS[dark ? "night" : { locked: "dawn", open: "day", empty: "dusk" }[mood]];
  return (
    <Svg width="100%" height={height} viewBox="0 0 400 100" preserveAspectRatio="none">
      <Path d="M0 46 C 60 14, 110 20, 170 42 S 300 62, 400 22 L400 100 L0 100 Z" fill={c[0]} fillOpacity={dark ? 0.7 : 0.75} />
      <Path d="M0 74 C 70 44, 140 48, 210 66 S 340 70, 400 48 L400 100 L0 100 Z" fill={c[1]} fillOpacity={0.85} />
      <Path d="M0 82 C 90 92, 170 60, 260 74 S 370 88, 400 78 L400 100 L0 100 Z" fill={c[2]} />
    </Svg>
  );
});

const SCENES = {
  dawn: { sky: ["#071B3A", "#0C4A60", "#2A9A80", "#CDEFB4"], hills: ["#4DAE8C", "#23806A", "#125A49", "#07302C"], path: ["#FFE9B0", "#357862", "#1F5B4E"], fade: 0.2 },
};

/**
 * Drawn on a 400×800 card and cropped to fit. The horizon sits at 44% of the
 * height; `sunY` (shared, 0..1) lifts the sun from behind the hills.
 */
export const Landscape = memo(function Landscape({ W, H, tone = "dawn", sunY, sunSize = 118, still, clouds = 0.5 }) {
  const c = SCENES[tone];
  const sun = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - sunY.value) * H * 0.2 }] }));
  const r = sunSize * 2.1;
  return (
    <View style={{ width: W, height: H, overflow: "hidden" }}>
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`ld-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.sky[0]} /><Stop offset="0.2" stopColor={c.sky[1]} />
            <Stop offset="0.36" stopColor={c.sky[2]} /><Stop offset="0.48" stopColor={c.sky[3]} />
          </LinearGradient>
        </Defs>
        <Rect width={W} height={H} fill={`url(#ld-${tone})`} />
      </Svg>
      {tone === "dawn" && <View style={StyleSheet.absoluteFill}><Stars width={W} height={H * 0.3} count={48} /></View>}
      <Animated.View style={[{ position: "absolute", left: W * 0.6 - r / 2, top: H * 0.31 - r / 2 }, sun]}><Sun size={sunSize} /></Animated.View>
      {!still && (
        <>
          <View style={{ position: "absolute", left: W * 0.02, top: H * 0.25 }}><Cloud width={W * 0.34} opacity={clouds} /></View>
          <View style={{ position: "absolute", left: W * 0.72, top: H * 0.17 }}><Cloud width={W * 0.4} opacity={clouds * 0.7} /></View>
        </>
      )}
      <Svg width={W} height={H} viewBox="0 0 400 800" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`lp-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.path[0]} /><Stop offset={c.fade} stopColor={c.path[1]} /><Stop offset="1" stopColor={c.path[2]} />
          </LinearGradient>
          <LinearGradient id={`ln-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.hills[2]} /><Stop offset="0.6" stopColor={c.hills[3]} />
          </LinearGradient>
        </Defs>
        <Path d="M0 356 C 50 318, 96 312, 150 340 S 250 372, 300 336 S 372 318, 400 330 L400 800 L0 800 Z" fill={c.hills[0]} />
        <Path d="M0 392 C 70 356, 130 366, 200 388 S 330 404, 400 362 L400 800 L0 800 Z" fill={c.hills[1]} />
        <Path d="M0 424 C 60 412, 130 392, 214 404 S 350 440, 400 420 L400 800 L0 800 Z" fill={`url(#ln-${tone})`} />
        {/* the path: narrow at the crest, wide by your feet */}
        <Path d="M212 404 C 262 416, 262 432, 214 446 C 150 464, 128 488, 196 520 C 286 562, 250 640, 40 800 L 330 800 C 372 660, 372 560, 262 512 C 214 490, 218 474, 262 456 C 310 436, 292 412, 222 404 Z" fill={`url(#lp-${tone})`} />
      </Svg>
    </View>
  );
});

/** The view through the small door, 100×150. */
const DoorView = memo(function DoorView({ id }) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 150">
      <Defs>
        <LinearGradient id={`${id}-s`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#7DB6FF" /><Stop offset="0.45" stopColor="#CFE5FF" /><Stop offset="0.62" stopColor="#FFF0C4" />
        </LinearGradient>
        <LinearGradient id={`${id}-d`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFDF57" /><Stop offset="1" stopColor="#FFB31F" />
        </LinearGradient>
        <RadialGradient id={`${id}-g`} cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0.3" stopColor="#FFE27A" stopOpacity="0.9" /><Stop offset="1" stopColor="#FFE9B0" stopOpacity="0" />
        </RadialGradient>
        <ClipPath id={`${id}-c`}><Path d="M0 0 H70 Q100 0 100 30 V150 H0 Z" /></ClipPath>
      </Defs>
      <G clipPath={`url(#${id}-c)`}>
        <Rect width="100" height="150" fill={`url(#${id}-s)`} />
        <Circle cx="64" cy="50" r="34" fill={`url(#${id}-g)`} /><Circle cx="64" cy="50" r="17" fill={`url(#${id}-d)`} />
        <Path d="M0 84 C 18 66, 34 68, 54 82 S 86 84, 100 72 V150 H0 Z" fill="#A5D6BE" />
        <Path d="M0 100 C 24 88, 48 96, 66 98 S 92 90, 100 86 V150 H0 Z" fill="#5DB887" />
        <Path d="M0 112 C 30 106, 60 100, 100 112 V150 H0 Z" fill="#2F9468" />
        <Path d="M54 106 C 76 110, 74 116, 56 121 C 34 128, 34 136, 48 150 H88 C 66 138, 62 131, 76 124 C 90 116, 82 107, 58 105 Z" fill="#FFF1C2" />
      </G>
    </Svg>
  );
});

export const Door = memo(function Door({ width = 90, open }) {
  const wide = useSharedValue(1);
  const swing = open || wide;
  const h = width * 1.5;
  const leaf = useAnimatedStyle(() => ({ transform: [{ perspective: width * 7 }, { rotateY: `${-swing.value * 118}deg` }] }));
  return (
    <View style={{ width: width * 1.45, height: h, alignItems: "flex-end" }}>
      <View style={{ width, height: h }}>
        <DoorView id={`dv${Math.round(width)}`} />
        <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: "left", backgroundColor: FIRE.main, borderTopRightRadius: width * 0.3 }, leaf]}>
          <View style={{ position: "absolute", right: width * 0.12, top: h * 0.5, width: width * 0.09, height: width * 0.09, borderRadius: width, backgroundColor: "#FFE27A" }} />
        </Animated.View>
      </View>
    </View>
  );
});
