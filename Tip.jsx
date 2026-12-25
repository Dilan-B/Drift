/**
 * Tip.jsx
 * Explanations are shown once, in a popup, and never again: screens you use
 * every day don't carry instructions.
 *
 *   const tip = useTip("proof");
 *   <Tip tip={tip} title={tr("…")} rows={[{ Icon, title, text }]} dark={dark} />
 *
 * Also home to the bottom Sheet and its Button. The sheet is a plain view, not
 * a <Modal>: iOS drops a modal presented while another is still closing.
 */
import React, { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { FF, FIRE, getTheme } from "./theme";
import { Press } from "./Motion";
import { tr } from "./i18n";

/** kind: "primary" | "fire" (go!) | "quiet" */
export function Button({ label, onPress, dark, disabled, kind = "primary" }) {
  const { ink, earn } = getTheme(dark);
  const bg = disabled ? ink.ghost : { primary: earn.deep, fire: FIRE.main, quiet: "transparent" }[kind];
  const fg = disabled ? ink.mid : { primary: dark ? "#0A1230" : "#FFFFFF", fire: FIRE.onFire, quiet: ink.mid }[kind];
  return (
    <Press onPress={onPress} disabled={disabled} haptic={kind === "quiet" ? "Soft" : "Medium"} style={[st.button, { backgroundColor: bg }]}>
      <Text style={{ fontFamily: kind === "quiet" ? FF.bodyMed : FF.display, fontSize: 17, color: fg }}>{label}</Text>
    </Press>
  );
}

export function Sheet({ onDismiss, dark, children }) {
  const { paper } = getTheme(dark);
  const t = useSharedValue(0);
  useEffect(() => { t.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) }); }, [t]);
  const back = useAnimatedStyle(() => ({ opacity: t.value }));
  const card = useAnimatedStyle(() => ({ opacity: Math.min(1, t.value * 2), transform: [{ translateY: (1 - t.value) * 60 }] }));
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 260, justifyContent: "flex-end" }]} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(7,11,42,0.6)" }, back]}>
        <Pressable style={{ flex: 1 }} onPress={onDismiss} accessibilityLabel={tr("Close")} />
      </Animated.View>
      <Animated.View style={[st.sheet, { backgroundColor: paper.warm }, card]}>{children}</Animated.View>
    </View>
  );
}

const seenKey = (id) => `drift_${id}_seen`; // per phone, and never cleared
const seen = new Set();

/** `due` is undefined until storage has answered, then true or false. */
export function useTip(id) {
  const [due, setDue] = useState(seen.has(id) ? false : undefined);
  useEffect(() => {
    if (seen.has(id)) return;
    AsyncStorage.getItem(seenKey(id)).then((v) => setDue(!v && !seen.has(id))).catch(() => setDue(false));
  }, [id]);
  const done = useCallback(() => {
    seen.add(id);
    setDue(false);
    AsyncStorage.setItem(seenKey(id), "1").catch(() => {});
  }, [id]);
  return { due, done };
}

export default function Tip({ tip, title, rows, dark }) {
  const { ink, paper, earn } = getTheme(dark);
  // The screen it explains arrives first, then the tip.
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (!tip.due) { setUp(false); return; }
    const id = setTimeout(() => setUp(true), 650);
    return () => clearTimeout(id);
  }, [tip.due]);
  if (!tip.due || !up) return null;
  return (
    <Sheet onDismiss={tip.done} dark={dark}>
      <Text style={[st.title, { color: ink.deep }]}>{title}</Text>
      <View style={{ gap: 18, marginTop: 20, marginBottom: 16 }}>
        {rows.map(({ Icon, title: head, text }, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 4 }}>
            <View style={{ width: 46, height: 46, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: paper.sand }}>
              <Icon size={22} color={earn.deep} strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1 }}>
              {!!head && <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: ink.deep }}>{head}</Text>}
              <Text style={{ fontFamily: FF.body, fontSize: 15, lineHeight: 21, color: ink.mid }}>{text}</Text>
            </View>
          </View>
        ))}
      </View>
      <Button label={tr("Got it")} onPress={tip.done} dark={dark} />
    </Sheet>
  );
}

const st = StyleSheet.create({
  sheet: { borderTopLeftRadius: 40, borderTopRightRadius: 40, padding: 22, paddingTop: 28, paddingBottom: Platform.OS === "ios" ? 34 : 20 },
  title: { fontFamily: FF.display, fontSize: 30, lineHeight: 35, letterSpacing: -0.9, paddingHorizontal: 4 },
  button: { height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", marginTop: 10 },
});
