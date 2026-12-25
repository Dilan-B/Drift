/**
 * ParentPinPad.jsx
 * Child device: "Manage app access" → this pin pad → Apple's native app picker.
 *
 * The parent is standing next to the kid, so this is one step, not a settings
 * page: enter the family PIN, and on a correct PIN the picker opens straight
 * away. Picking apps puts this child in CUSTOM mode (the verify call flips it
 * server-side with the service role — the child can't write its own policy).
 *
 * Parent PINs are 4–8 digits, so there's no auto-submit on the 4th digit; the
 * ✓ key becomes active from 4 digits on.
 */
import React, { useEffect, useRef, useState } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet, Modal, Platform,
  StatusBar, ActivityIndicator, Animated, Alert,
} from "react-native";
import { getTheme, FF } from "./theme";
import { CloseIcon, CheckIcon } from "./Icons";
import { selectionTick, notify } from "./haptics";
import { presentAppPicker, isAvailable as screenTimeAvailable } from "./screenTime";
import { verifyFamilyPin } from "./family";

import { tr } from "./i18n";
const MIN = 4;
const MAX = 8;
// Explicit rows: letting the keys wrap put four on a row on wider iPhones.
const ROWS = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["del", "0", "ok"]];

// Copy for a refused PIN. "locked" comes from the server's attempt limiter
// (family-pin / check_family_pin): 5 wrong guesses lock the PIN, for longer
// each time, so a kid can't run through all 10,000 four-digit PINs.
function pinErrorText(res) {
  if (res.reason === "no_pin") return tr("A parent needs to set a PIN in their app first.");
  if (res.reason === "network") return tr("Couldn't check the PIN. Try again.");
  if (res.reason === "locked") {
    const until = res.lockedUntil ? new Date(res.lockedUntil).getTime() : 0;
    const mins = until ? Math.max(1, Math.ceil((until - Date.now()) / 60000)) : 0;
    if (!mins) return tr("Too many wrong tries. The PIN is locked for now.");
    return mins >= 90
      ? tr("Too many wrong tries. Try again in about {{n}} hours.", { n: Math.round(mins / 60) })
      : tr("Too many wrong tries. Try again in {{n}} min.", { n: mins });
  }
  if (typeof res.attemptsLeft === "number" && res.attemptsLeft <= 2) {
    return res.attemptsLeft === 1
      ? tr("That PIN isn't right. 1 try left before it locks.")
      : tr("That PIN isn't right. {{n}} tries left before it locks.", { n: res.attemptsLeft });
  }
  return tr("That PIN isn't right.");
}

export default function ParentPinPad({ visible, onClose, dark, familyId }) {
  const t = getTheme(dark);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const shake = useRef(new Animated.Value(0)).current;

  useEffect(() => { if (visible) { setPin(""); setErr(""); } }, [visible]);

  const press = (k) => {
    if (busy) return;
    selectionTick();
    setErr("");
    if (k === "del") setPin((p) => p.slice(0, -1));
    else if (k === "ok") submit();
    else setPin((p) => (p.length < MAX ? p + k : p));
  };

  const wrong = (message) => {
    notify(false);
    setErr(message);
    setPin("");
    Animated.sequence([10, -10, 7, -7, 0].map((x) =>
      Animated.timing(shake, { toValue: x, duration: 55, useNativeDriver: true }),
    )).start();
  };

  async function submit() {
    if (pin.length < MIN || !familyId) return;
    setBusy(true);
    const res = await verifyFamilyPin(familyId, pin, "custom");
    setBusy(false);
    if (!res.ok) {
      wrong(pinErrorText(res));
      return;
    }
    notify(true);
    onClose?.();
    if (!screenTimeAvailable()) {
      Alert.alert(tr("Not available here"), tr("Picking apps needs the App Store or TestFlight version of Drift."));
      return;
    }
    // Let the modal finish dismissing; iOS won't present the picker over a
    // sheet that is still animating away.
    setTimeout(() => { presentAppPicker(); }, 450);
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[s.root, { backgroundColor: t.paper.warm }]}>
        <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
        <View style={s.header}>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <CloseIcon size={22} color={t.ink.mid} />
          </TouchableOpacity>
        </View>

        <View style={s.top}>
          <Text style={[s.title, { color: t.ink.deep }]}>{tr("Parent PIN")}</Text>
          <Text style={[s.sub, { color: t.ink.mid }]}>{tr("Enter it to choose which apps are blocked.")}</Text>

          <Animated.View style={[s.dots, { transform: [{ translateX: shake }] }]}>
            {Array.from({ length: Math.max(MIN, pin.length) }, (_, i) => (
              <View
                key={i}
                style={[s.dot, {
                  borderColor: t.ink.mid,
                  backgroundColor: i < pin.length ? t.ink.deep : "transparent",
                }]}
              />
            ))}
          </Animated.View>
          <View style={{ height: 22, justifyContent: "center" }}>
            {busy ? <ActivityIndicator color={t.earn.sage} />
              : err ? <Text style={s.err}>{err}</Text> : null}
          </View>
        </View>

        <View style={s.pad}>
          {ROWS.map((row) => (
            <View key={row[0]} style={s.row}>
              {row.map((k) => {
                const isOk = k === "ok";
                const okReady = isOk && pin.length >= MIN && !busy;
                return (
                  <TouchableOpacity
                    key={k}
                    onPress={() => press(k)}
                    disabled={(isOk && !okReady) || (k === "del" && !pin)}
                    activeOpacity={0.6}
                    style={[s.key, {
                      backgroundColor: isOk ? (okReady ? t.earn.deep : "transparent")
                        : k === "del" ? "transparent" : t.paper.card,
                      borderColor: k === "del" || isOk ? "transparent" : t.ink.border,
                    }]}
                    accessibilityLabel={k === "del" ? tr("Delete") : isOk ? tr("Confirm") : k}
                  >
                    {k === "del" ? (
                      <Text style={[s.keyAlt, { color: pin ? t.ink.mid : t.ink.faint }]}>⌫</Text>
                    ) : isOk ? (
                      <CheckIcon size={24} color={okReady ? (dark ? t.ink.void : "#FFFFFF") : t.ink.faint} />
                    ) : (
                      <Text style={[s.keyText, { color: t.ink.deep }]}>{k}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, paddingTop: Platform.OS === "ios" ? 18 : 36 },
  header: { paddingHorizontal: 20, alignItems: "flex-end" },
  top: { alignItems: "center", paddingHorizontal: 28, marginTop: 24 },
  title: { fontFamily: FF.display, fontSize: 30, letterSpacing: -0.3 },
  sub: { fontFamily: FF.body, fontSize: 14, marginTop: 6, textAlign: "center" },
  dots: { flexDirection: "row", gap: 16, marginTop: 34, marginBottom: 12 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5 },
  err: { color: "#D33A4B", fontFamily: FF.bodyMed, fontSize: 13 },
  pad: { gap: 16, marginTop: "auto", marginBottom: 56 },
  row: { flexDirection: "row", justifyContent: "center", gap: 26 },
  key: {
    width: 76, height: 76, borderRadius: 38, borderWidth: 1,
    alignItems: "center", justifyContent: "center",
  },
  keyText: { fontFamily: FF.display, fontSize: 30 },
  keyAlt: { fontSize: 26 },
});
