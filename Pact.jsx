/**
 * Pact.jsx
 * What a pact looks like: the row on Today, and the sheets that offer one,
 * ask about one and say how it ended. State: usePact.js.
 */
import React, { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import steady from "./steady";
import { Avatar } from "./Friends";
import { CheckIcon, LockIcon } from "./Icons";
import { Press, rise, settle } from "./Motion";
import { Button, Sheet } from "./Tip";
import { FF, getTheme } from "./theme";
import { tr } from "./i18n";

function Face({ who, size, dark, back, left }) {
  const { earn } = getTheme(dark);
  const dot = Math.round(size * 0.42);
  return (
    <View style={{ borderRadius: size, borderWidth: 3, borderColor: back }}>
      <Avatar name={who.username || ""} uri={who.avatar_url} size={size} />
      {who.done && (
        <Animated.View entering={settle(0)} style={{ position: "absolute", [left ? "left" : "right"]: -5, bottom: -3, width: dot, height: dot, borderRadius: dot, alignItems: "center", justifyContent: "center", backgroundColor: earn.green, borderWidth: 2, borderColor: back }}>
          <CheckIcon size={dot * 0.55} color={dark ? "#0A1230" : "#FFFFFF"} strokeWidth={3} />
        </Animated.View>
      )}
    </View>
  );
}

function Pair({ me, them, size, dark, back }) {
  return (
    <View style={{ flexDirection: "row" }}>
      <Face who={me} size={size} dark={dark} back={back} left />
      <View style={{ marginLeft: -size * 0.2 }}><Face who={them} size={size} dark={dark} back={back} /></View>
    </View>
  );
}

/** Takes the "work saved" row's place on Today while a pact is on. */
export const PactRow = steady(function PactRow({ pact, onPress, dark }) {
  const { ink, paper } = getTheme(dark);
  const { me, them, invited, joined } = pact;
  const line = invited ? tr("{{username}} wants a pact", them)
    : !me.done ? tr("Your turn: finish a task")
    : joined ? tr("Waiting for {{username}} to finish", them) : tr("Waiting for {{username}} to join", them);
  return (
    <Animated.View entering={rise(0)} layout={LinearTransition.duration(240)}>
      <Press onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 76, borderRadius: 38, paddingVertical: 10, paddingLeft: 14, paddingRight: 22, marginBottom: 20, backgroundColor: paper.sand }}>
        <Pair me={me} them={them} size={44} dark={dark} back={paper.sand} />
        <Text style={{ flex: 1, fontFamily: FF.bodyBold, fontSize: 15.5, lineHeight: 20, color: ink.deep }} numberOfLines={2}>{line}</Text>
        {!invited && <LockIcon size={18} color={ink.mid} strokeWidth={2.3} />}
      </Press>
    </Animated.View>
  );
});

export const pactProblem = (why, them) => Alert.alert(
  why === "busy" ? tr("You or {{username}} is already in a pact.", them) : tr("Something went wrong"),
  why === "busy" ? undefined : why === "limit" ? tr("That's a lot of pacts for one day. Try again tomorrow.") : tr("Please try again."),
);

/** `mode`: "start" (you're offering) or "answer" (they are). `onGo` / `onNo` resolve when it's done. */
export function PactSheet({ mode, me, them, onGo, onNo, onClose, dark }) {
  const { ink, paper } = getTheme(dark);
  const [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); await fn(); setBusy(false); };
  const asked = mode === "answer";
  return (
    <Sheet onDismiss={busy ? undefined : onClose} dark={dark}>
      <Animated.View entering={rise(0)} style={{ alignItems: "center", marginBottom: 18 }}><Pair me={{ ...me, done: false }} them={{ ...them, done: false }} size={84} dark={dark} back={paper.warm} /></Animated.View>
      <Text style={[st.title, { color: ink.deep }]}>{asked ? tr("{{username}} wants a pact", them) : tr("Pact with {{username}}", them)}</Text>
      <Text style={[st.text, { color: ink.mid }]}>{tr("Your apps stay locked until you both finish a task, or for 4 hours.")}</Text>
      {busy
        ? <View style={{ height: 60, marginTop: 10, justifyContent: "center" }}><ActivityIndicator color={ink.deep} /></View>
        : <Button kind="fire" label={asked ? tr("I'm in") : tr("Lock in")} onPress={() => run(onGo)} dark={dark} />}
      <Button kind="quiet" label={tr("Not now")} onPress={() => (onNo ? run(onNo) : onClose())} disabled={busy} dark={dark} />
    </Sheet>
  );
}

/** How it ended. `locked`: something else is still keeping the apps locked. */
export function PactOverSheet({ notice, locked, onClose, dark }) {
  const { ink, paper } = getTheme(dark);
  const { kind, me, them } = notice;
  const won = kind === "done";
  return (
    <Sheet onDismiss={onClose} dark={dark}>
      <Animated.View entering={rise(0)} style={{ alignItems: "center", marginBottom: 18 }}><Pair me={won ? { ...me, done: true } : me} them={won ? { ...them, done: true } : them} size={84} dark={dark} back={paper.warm} /></Animated.View>
      <Text style={[st.title, { color: ink.deep }]}>
        {won ? tr("You both did it") : kind === "left" ? tr("{{username}} left the pact.", them) : kind === "declined" ? tr("{{username}} can't right now.", them) : tr("Time ran out on your pact.")}
      </Text>
      {locked ? <View style={{ height: 14 }} /> : <Text style={[st.text, { color: ink.mid }]}>{tr("Your apps are no longer held.")}</Text>}
      <Button kind={won ? "fire" : "primary"} label={tr("Continue")} onPress={onClose} dark={dark} />
    </Sheet>
  );
}

export const confirmLeave = (pact, onYes) => Alert.alert(tr("Leave the pact?"), tr("{{username}} will be told, and both your apps unlock.", pact.them), [
  { text: tr("Cancel"), style: "cancel" },
  { text: tr("Leave pact"), style: "destructive", onPress: onYes },
]);

const st = StyleSheet.create({
  title: { fontFamily: FF.display, fontSize: 28, lineHeight: 33, letterSpacing: -0.8, textAlign: "center" },
  text: { fontFamily: FF.body, fontSize: 16, lineHeight: 22, textAlign: "center", marginTop: 8, marginBottom: 12, paddingHorizontal: 10 },
});
