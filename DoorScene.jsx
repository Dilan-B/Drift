/**
 * DoorScene.jsx
 * The end of the tutorial. Hold the button and the door swings open while you
 * drift toward it. Let go early and it falls shut. Once it's open you carry on
 * through, into the app.
 *
 * This is only the room. The doorway is a real hole, and the app itself is what
 * shows through it; `arrive` (see Arrival.jsx) moves both in one unbroken motion.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, Extrapolation, FadeIn, FadeOut, cancelAnimation, interpolate, runOnJS, runOnUI, useAnimatedReaction,
  useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { FF, FIRE } from "./theme";
import { impact, notify } from "./haptics";
import { useClock } from "./Motion";
import { ARRIVE_MS, COMMIT, glide } from "./Arrival";
import { tr } from "./i18n";

const HOLD_MS = ARRIVE_MS * COMMIT;
const CLEAR = 0.68; // the wall has passed the status bar
const MOTES = 14;
const AJAR = 9; // degrees open before you touch it, so light shows at the edge
const CL = Extrapolation.CLAMP;

/** Dust drifting in the light from the door. */
function Mote({ i, t, hold, W, H }) {
  const seed = ((i * 61.8) % 100) / 100, size = 2 + (i % 3);
  const a = useAnimatedStyle(() => {
    const life = (t.value * (0.07 + (i % 4) * 0.02) + seed) % 1;
    return {
      opacity: hold.value * Math.sin(life * Math.PI) * 0.85,
      transform: [
        { translateX: (seed - 0.5) * W * 0.8 + Math.sin(t.value * 0.7 + i) * 14 },
        { translateY: H * (0.5 + ((i * 29) % 40) / 100) - life * H * 0.22 },
      ],
    };
  });
  return <Animated.View style={[{ position: "absolute", left: W / 2, top: 0, width: size, height: size, borderRadius: size, backgroundColor: "#FFF1C2" }, a]} />;
}

/** The room: a wall with a door-shaped hole, and a floor for the light to fall on. */
function Room({ W, H, d }) {
  const r = d.w * 0.3;
  const hole = `M${d.x} ${d.y} H${d.x + d.w - r} Q${d.x + d.w} ${d.y} ${d.x + d.w} ${d.y + r} V${d.y + d.h} H${d.x} Z`;
  return (
    <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="rm-w" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#0A1038" /><Stop offset="1" stopColor="#1A2566" /></LinearGradient>
        <LinearGradient id="rm-f" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#141D55" /><Stop offset="1" stopColor="#070B28" /></LinearGradient>
      </Defs>
      <Path fillRule="evenodd" fill="url(#rm-w)" d={`M0 0 H${W} V${H} H0 Z ${hole}`} />
      <Rect x="0" y={d.y + d.h} width={W} height={H - d.y - d.h} fill="url(#rm-f)" />
    </Svg>
  );
}

export default function DoorScene({ active, arrive, dark, onHolding, onClear, onDone }) {
  const { width: W, height: H } = useWindowDimensions();
  const reduce = useReducedMotion();
  const t = useClock(active && !reduce);
  const open = useDerivedValue(() => glide(arrive.value, 0, COMMIT + 0.04)); // how far the door has swung
  const idle = useSharedValue(0);
  const [held, setHeld] = useState(false);
  const [walking, setWalking] = useState(false);
  const committed = useRef(false);
  const beatId = useRef(null);
  const d = { w: W * 0.46, h: H * 0.38, x: W * 0.3, y: H * 0.27 };
  const glow = dark ? ["#DCE8FF", "#8FB4FF"] : ["#FFE9A8", "#FFD23F"];

  useEffect(() => {
    if (active && !reduce) idle.value = withRepeat(withTiming(1, { duration: 1900, easing: Easing.out(Easing.quad) }), -1);
    return () => cancelAnimation(idle);
  }, [active, reduce, idle]);

  const stopBeat = useCallback(() => { clearTimeout(beatId.current); beatId.current = null; }, []);
  useEffect(() => stopBeat, [stopBeat]);

  // The hinge: soft ticks that come closer together as it swings.
  const startBeat = useCallback((from, ms) => {
    stopBeat();
    const t0 = Date.now();
    const beat = () => {
      const k = Math.min(1, (Date.now() - t0) / ms), p = from + (1 - from) * k;
      impact(p < 0.5 ? "Soft" : p < 0.85 ? "Light" : "Medium");
      if (k < 1) beatId.current = setTimeout(beat, 210 - 120 * p);
    };
    beat();
  }, [stopBeat]);

  const finish = useCallback(() => { onDone?.(); }, [onDone]);
  const clear = useCallback(() => { onClear?.(); }, [onClear]);
  const commit = useCallback(() => {
    committed.current = true;
    stopBeat();
    setWalking(true);
    notify(true);
  }, [stopBeat]);

  // One animation from the first touch to the finished app, so nothing in the
  // middle can stall it: JS only hears about the milestones.
  const run = () => {
    runOnUI(() => {
      arrive.value = withTiming(1, { duration: ARRIVE_MS * (1 - arrive.value), easing: Easing.linear }, (ok) => { if (ok) runOnJS(finish)(); });
    })();
  };
  const pressIn = () => {
    if (committed.current) return;
    setHeld(true);
    onHolding?.(true);
    const from = Math.min(1, arrive.value / COMMIT);
    startBeat(from, HOLD_MS * (1 - from));
    run();
  };
  const pressOut = () => {
    if (committed.current || reader) return;
    setHeld(false);
    onHolding?.(false);
    stopBeat();
    runOnUI(() => {
      if (arrive.value < COMMIT) arrive.value = withTiming(0, { duration: 700, easing: Easing.out(Easing.quad) });
    })();
  };

  useAnimatedReaction(() => arrive.value >= COMMIT, (now, prev) => { if (active && now && prev === false) runOnJS(commit)(); }, [active]);
  useAnimatedReaction(() => arrive.value >= CLEAR, (now, prev) => { if (active && now && prev === false) runOnJS(clear)(); }, [active]);

  // VoiceOver can't hold, so a plain activation opens it.
  const [reader, setReader] = useState(false);
  useEffect(() => { AccessibilityInfo.isScreenReaderEnabled().then(setReader).catch(() => {}); }, []);

  const cx = d.x + d.w / 2, cy = d.y + d.h * 0.56;
  // Walking toward a wall: its size goes as one over the distance left.
  const room = useAnimatedStyle(() => {
    const k = Math.min(1, Math.max(0, (arrive.value - 0.08) / 0.7));
    return { opacity: k < 1 ? 1 : 0, transform: [{ translateX: (W / 2 - cx) * k * k }, { scale: reduce ? 1 : 1 / (1 - 0.9 * k * k) }] };
  });
  const leaf = useAnimatedStyle(() => ({ transform: [{ perspective: 900 }, { rotateY: `${-(AJAR + open.value * 101)}deg` }] }));
  const shade = useAnimatedStyle(() => ({ opacity: 0.1 + open.value * 0.45 }));
  const light = useAnimatedStyle(() => ({ opacity: 0.12 + open.value * 0.88 }));
  const beam = useAnimatedStyle(() => ({ opacity: interpolate(open.value, [0.08, 0.6], [0, 1], CL), transform: [{ scaleX: 0.45 + open.value * 0.55 }] }));
  const words = useAnimatedStyle(() => ({ opacity: interpolate(arrive.value, [0, COMMIT * 0.7], [1, 0], CL) }));

  const fill = useAnimatedStyle(() => ({ transform: [{ translateX: -(1 - Math.min(1, arrive.value / COMMIT)) * (W - 48) }] }));
  const btn = useAnimatedStyle(() => ({ transform: [{ scale: 1 - Math.min(1, arrive.value * 12) * 0.03 }], shadowOpacity: 0.2 + open.value * 0.5 }));
  const halo = useAnimatedStyle(() => ({
    opacity: (1 - idle.value) * 0.5 * (arrive.value > 0.005 ? 0 : 1),
    transform: [{ scaleX: 1 + idle.value * 0.07 }, { scaleY: 1 + idle.value * 0.32 }],
  }));

  return (
    <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]} pointerEvents={active ? "auto" : "none"}>
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [cx, cy, 0] }, room]}>
        <Room W={W} H={H} d={d} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, light]}>
          <Svg width={W} height={H}>
            <Defs>
              <RadialGradient id="rm-g" cx={cx} cy={cy} rx={W * 0.75} ry={H * 0.36} gradientUnits="userSpaceOnUse">
                <Stop offset="0.3" stopColor={glow[0]} stopOpacity="0.5" /><Stop offset="1" stopColor={glow[1]} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            {/* the glow falls on the wall, never over the view */}
            <Path fillRule="evenodd" fill="url(#rm-g)" d={`M0 0 H${W} V${d.y + d.h} H0 Z M${d.x} ${d.y} H${d.x + d.w * 0.7} Q${d.x + d.w} ${d.y} ${d.x + d.w} ${d.y + d.w * 0.3} V${d.y + d.h} H${d.x} Z`} />
          </Svg>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, top: d.y + d.h, transformOrigin: [d.x + d.w / 2, 0, 0] }, beam]}>
          <Svg width={W} height={H - d.y - d.h}>
            <Defs>
              <LinearGradient id="rm-b" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={dark ? "#DCE8FF" : "#FFF3CF"} stopOpacity="0.95" /><Stop offset="0.75" stopColor={dark ? "#8FB4FF" : "#FFC766"} stopOpacity="0" /></LinearGradient>
            </Defs>
            <Path fill="url(#rm-b)" d={`M${d.x + d.w * 0.3} 0 H${d.x + d.w * 0.72} C ${d.x + d.w * 1.15} 40, ${d.x + d.w * 0.95} 66, ${d.x + d.w * 0.6} 88 C ${d.x + d.w * 0.1} 122, ${d.x + d.w * 1.3} 160, ${d.x + d.w * 0.8} ${H * 0.35} H${d.x - d.w * 0.5} C ${d.x + d.w * 0.3} 170, ${d.x - d.w * 0.45} 120, ${d.x + d.w * 0.1} 80 C ${d.x + d.w * 0.6} 50, ${d.x + d.w * 0.5} 24, ${d.x + d.w * 0.3} 0 Z`} />
          </Svg>
        </Animated.View>

        <Animated.View style={[{ position: "absolute", left: d.x, top: d.y, width: d.w, height: d.h, transformOrigin: "left" }, leaf]}>
          <View style={{ flex: 1, backgroundColor: FIRE.main, borderTopRightRadius: d.w * 0.3, overflow: "hidden" }}>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#063D2B" }, shade]} />
          </View>
          <View style={{ position: "absolute", right: 16, top: d.h * 0.5, width: 15, height: 15, borderRadius: 8, backgroundColor: FIRE.hot }} />
        </Animated.View>
        {!reduce && Array.from({ length: MOTES }, (_, i) => <Mote key={i} i={i} t={t} hold={open} W={W} H={H} />)}
      </Animated.View>

      {!walking && (
        <>
          <Animated.View entering={FadeIn.duration(350)} exiting={FadeOut.duration(160)} style={st.top} pointerEvents="none">
            <Animated.View style={words}>
              <Text style={st.title}>{tr("Your day is waiting")}</Text>
              <Text style={st.sub}>{tr("Hold the button to open the door.")}</Text>
            </Animated.View>
          </Animated.View>
          <Animated.View exiting={FadeOut.duration(180)} style={st.dock} pointerEvents="box-none">
            <Animated.View pointerEvents="none" style={[st.halo, halo]} />
            <Animated.View style={[st.shadow, btn]}>
              <Pressable
                onPressIn={pressIn} onPressOut={pressOut}
                onPress={reader ? run : undefined}
                pressRetentionOffset={{ top: 300, bottom: 120, left: 120, right: 120 }}
                accessibilityRole="button" accessibilityLabel={tr("Hold to open")}
                style={st.button}
              >
                <Animated.View style={[st.fill, fill]} />
                <Text style={st.label}>{held ? tr("Keep holding") : tr("Hold to open")}</Text>
              </Pressable>
            </Animated.View>
          </Animated.View>
        </>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  top: { position: "absolute", top: "10%", left: 24, right: 24, height: 130, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: FF.display, fontSize: 36, lineHeight: 42, letterSpacing: -0.9, color: "#FFFFFF", textAlign: "center" },
  sub: { fontFamily: FF.body, fontSize: 17, color: "rgba(255,255,255,0.78)", textAlign: "center", marginTop: 8 },
  dock: { position: "absolute", left: 24, right: 24, bottom: 52 },
  halo: { ...StyleSheet.absoluteFillObject, borderRadius: 36, borderWidth: 2, borderColor: "#FFFFFF" },
  shadow: { shadowColor: FIRE.hot, shadowOffset: { width: 0, height: 0 }, shadowRadius: 22 },
  button: { height: 72, borderRadius: 36, overflow: "hidden", backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  fill: { ...StyleSheet.absoluteFillObject, backgroundColor: FIRE.hot },
  label: { fontFamily: FF.display, fontSize: 19, color: "#0E1B3D", letterSpacing: -0.2 },
});
