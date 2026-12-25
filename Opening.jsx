/**
 * Opening.jsx
 * What you see from tapping the icon to being in the app. The launch screen is
 * plain green (SplashScreen.storyboard, same GREEN); this takes over from it on
 * the first frame. The logo's D lights up as a window with the sun rising in it,
 * and once the app behind is ready the window grows until you're through it.
 *
 * After that it stays as the veil: drawVeil() covers a change of screen (sign-up
 * into the app) in paper and clears once the next one has loaded.
 *
 * App.js mounts <Opening/> above everything. Whatever isn't ready to be seen
 * (BootSplash in Drift.jsx) calls useHoldOpening(); useOpened() tells a screen
 * when it's being revealed, so its own entrance isn't spent out of sight.
 */
import React, { useEffect, useState, useSyncExternalStore } from "react";
import { StatusBar, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, Extrapolation, interpolate, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { Sun } from "./Sky";

export const GREEN = "#0B5A43";
export const PAPER = "#F3F7FE";
const INTRO_MS = 950, OPEN_MS = 1200, ZOOM = 7;
const CL = Extrapolation.CLAMP;

// ── Who is ready ─────────────────────────────────────────────
let holds = 1; // the app module itself, until App.js lets go
let loaded = false;
let lit = false;
let opened = false;
let arrived = false;
let veiled = false;
const listeners = new Set();
const tell = () => listeners.forEach((f) => f());
const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };
const release = () => { holds -= 1; tell(); };
/** App.js: the app is on screen behind us. The heavy part is over, so start moving. */
export const releaseOpening = () => { loaded = true; release(); };
export function useHoldOpening() {
  useEffect(() => { holds += 1; tell(); return release; }, []);
}
/** The D has finished lighting up and stands still. Putting the app on screen blocks
 *  the UI for a moment, so Drift.jsx waits for this: nobody sees a still picture stall. */
export const useIntroDone = () => useSyncExternalStore(subscribe, () => lit);
export const useOpened = () => useSyncExternalStore(subscribe, () => opened);
/** Resolves once the veil is drawn; change the screen after that. */
export const drawVeil = () => { veiled = true; tell(); return new Promise((r) => setTimeout(r, 220)); };
/** Through the window: time for words to come in. */
export const useArrived = () => useSyncExternalStore(subscribe, () => arrived);
const useReady = () => useSyncExternalStore(subscribe, () => holds <= 0);

function Veil() {
  const on = useSyncExternalStore(subscribe, () => veiled);
  const ready = useReady();
  const o = useSharedValue(0);
  useEffect(() => { if (on) o.value = withTiming(1, { duration: 180 }); }, [on, o]);
  useEffect(() => {
    if (!on) return;
    if (!ready) { o.value = 1; return; }
    const lift = () => { veiled = false; tell(); };
    const id = setTimeout(() => {
      o.value = withTiming(0, { duration: 520, easing: Easing.inOut(Easing.quad) }, (ok) => { if (ok) runOnJS(lift)(); });
    }, 420); // drawn, and the new screen has had a moment behind it
    return () => clearTimeout(id);
  }, [on, ready, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return on ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: PAPER }, a]} /> : null;
}

// ── The D ────────────────────────────────────────────────────
// Logo B (store/source/icon.py), moved to 0,0: 520 × 672.
const D = "M0 0H234C418 0 520 142 520 336S418 672 234 672H0Z";

export default function Opening() {
  const { width: W, height: H } = useWindowDimensions();
  const reduce = useReducedMotion();
  const ready = useReady();
  const shown = useOpened();
  const introDone = useIntroDone();
  const [gone, setGone] = useState(false);
  const light = useSharedValue(0), rise = useSharedValue(0), go = useSharedValue(0);
  const w = W * 0.38, h = (w * 672) / 520, k = w / 520;
  const x = (W - w) / 2, y = (H - h) / 2;

  const begun = useSyncExternalStore(subscribe, () => loaded);
  useEffect(() => {
    if (!begun) return;
    light.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.quad) });
    rise.value = withDelay(60, withTiming(1, { duration: INTRO_MS - 60, easing: Easing.out(Easing.cubic) }));
    const id = setTimeout(() => { lit = true; tell(); }, reduce ? 300 : INTRO_MS);
    return () => clearTimeout(id);
  }, [begun, light, rise, reduce]);

  // `ready` can blink while one loading screen hands over to the next. Go once
  // frames come on time again, so the zoom never starts into a stall.
  useEffect(() => {
    if (!ready || !introDone || opened) return;
    let id, last = 0, calm = 0;
    const start = Date.now();
    const wait = (t) => {
      calm = last && t - last < 24 ? calm + 1 : 0;
      last = t;
      if (calm < 6 && Date.now() - start < 1500) { id = requestAnimationFrame(wait); return; }
      opened = true;
      tell();
      setTimeout(() => { arrived = true; tell(); }, reduce ? 0 : OPEN_MS * 0.62);
      const done = () => setGone(true);
      go.value = withTiming(1, { duration: reduce ? 300 : OPEN_MS, easing: Easing.bezier(0.45, 0, 0.45, 1) }, (ok) => { if (ok) runOnJS(done)(); });
    };
    id = requestAnimationFrame(wait);
    return () => cancelAnimationFrame(id);
  }, [ready, introDone, go, reduce]);

  // Eased in size, not in scale, so it doesn't lurch at the end.
  const wall = useAnimatedStyle(() => ({
    opacity: reduce ? 1 - go.value : interpolate(go.value, [0.9, 1], [1, 0], CL),
    transform: [{ scale: reduce ? 1 : Math.pow(ZOOM, go.value) }],
  }));
  const view = useAnimatedStyle(() => ({
    opacity: interpolate(go.value, [0.04, 0.42], [1, 0], CL),
    transform: [{ scale: reduce ? 1 : Math.pow(ZOOM, go.value) }],
  }));
  const lid = useAnimatedStyle(() => ({ opacity: 1 - light.value }));
  const sun = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - rise.value) * h * 0.42 }] }));
  const hills = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - rise.value) * h * 0.12 }] }));

  if (gone) return <Veil />;
  const s = w * 0.41, r = s * 2.1;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="auto" accessible={false}>
      {!shown && <StatusBar barStyle="light-content" />}
      <Animated.View style={[{ position: "absolute", left: x - 1, top: y - 1, width: w + 2, height: h + 2, overflow: "hidden" }, view]}>
        <Svg width={w + 2} height={h + 2} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="op-s" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#FFF7E3" /><Stop offset="0.7" stopColor="#FFE9BE" /></LinearGradient>
          </Defs>
          <Rect width={w + 2} height={h + 2} fill="url(#op-s)" />
        </Svg>
        <Animated.View style={[{ position: "absolute", left: w * 0.53 - r / 2, top: h * 0.333 - r / 2 }, sun]}><Sun size={s} /></Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, hills]}>
          <Svg width={w + 2} height={h * 1.15} viewBox="0 0 520 773" preserveAspectRatio="none">
            <Path d="M0 424 C 78 352, 156 356, 260 414 S 442 420, 520 372 V773 H0 Z" fill="#A5D6BE" />
            <Path d="M0 500 C 110 452, 220 482, 320 494 S 470 468, 520 448 V773 H0 Z" fill="#5DB887" />
            <Path d="M0 566 C 140 540, 330 520, 520 560 V773 H0 Z" fill="#2F9468" />
            <Path d="M290 536 C 390 548, 384 574, 302 596 C 216 620, 196 650, 190 773 H 372 C 330 690, 340 650, 392 620 C 440 590, 400 548, 312 534 Z" fill="#FFF1C2" />
          </Svg>
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: GREEN }, lid]} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, wall]}>
        <Svg width={W} height={H}>
          <Path fillRule="evenodd" fill={GREEN} transform={`translate(${x} ${y}) scale(${k})`}
            d={`M${-x / k - 9} ${-y / k - 9} H${(W - x) / k + 9} V${(H - y) / k + 9} H${-x / k - 9} Z ${D}`} />
        </Svg>
      </Animated.View>
    </View>
  );
}
