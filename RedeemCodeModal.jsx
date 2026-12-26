/**
 * RedeemCodeModal.jsx
 * Enter a Pro or cohort code to unlock Drift for free. Cohort codes are issued
 * to partner programmes (a research study, a school) and can grant permanent
 * access; personal codes usually run for a fixed number of days.
 *
 * Validation and granting happen server-side (redeem-code edge function →
 * public.redeem_cohort_code). Research cohort codes can require a study
 * participant ID: the server answers participant_id_required, and this sheet
 * then asks for the ID and resubmits both. Nothing is spent until it's valid. This collects the code, reports what was granted,
 * and asks the parent to refresh Pro state — that refresh is what dismisses the
 * paywall, so it is not optional.
 */
import React, { useRef, useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, Modal, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from "react-native";
import { getTheme, FF } from "./theme";
import { redeemProCode } from "./supabase";

import { tr } from "./i18n";
const REASON_MSG = {
  get empty() { return tr("Enter a code."); },
  invalid: tr("That code isn't valid."),
  inactive: tr("That code is no longer active."),
  expired: tr("That code has expired."),
  used_up: tr("That code has been fully redeemed."),
  rate_limit: tr("Too many attempts. Try again in a little while."),
  email_not_verified: tr("Verify your email address first, then redeem."),
  failed: tr("Couldn't redeem right now. Try again."),
  participant_id_invalid: tr("That participant ID doesn't look right. Check it with your study team."),
  participant_id_taken: tr("That participant ID has already been used. Check it with your study team."),
};

/** "permanent" or "until 6 Mar 2027" — what they actually got. */
function grantedFor(expiresAt) {
  if (!expiresAt) return tr("Your access doesn't expire.");
  const d = new Date(expiresAt);
  if (isNaN(d)) return tr("Your code unlocked Drift Pro.");
  return tr("Unlocked until {{toLocaleDateString}}.", { toLocaleDateString: d.toLocaleDateString(undefined, {
    day: "numeric", month: "short", year: "numeric",
  }) });
}

export default function RedeemCodeModal({ visible, onClose, onRedeemed, dark = false }) {
  const { ink, paper, earn, fx } = getTheme(dark);
  const [code, setCode] = useState("");
  // Shown only once the server says this code belongs to a study.
  const [needsId, setNeedsId] = useState(false);
  const [participantId, setParticipantId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [granted, setGranted] = useState(null);   // { cohort, expiresAt }
  // Whether the parent has been told about a successful redemption yet.
  const notified = useRef(false);

  /**
   * Tell the parent the grant landed — AFTER the confirmation has been seen.
   *
   * On the paywall, onRedeemed refreshes Pro state, which flips proAccess,
   * which stops Drift.jsx rendering the paywall branch — and this sheet is
   * mounted inside that branch. Calling it the moment the server said yes
   * tore the sheet down before "Unlocked until…" could paint: the app simply
   * appeared, with no sign of what had been granted or for how long.
   */
  const notifyOnce = () => {
    if (notified.current) return;
    notified.current = true;
    onRedeemed?.();
  };

  // Back to a blank form. ProfileScreen keeps this sheet mounted between
  // openings, so without it the next open would still show the last success.
  const reset = () => {
    setCode(""); setError(""); setDone(false); setBusy(false); setGranted(null);
    setNeedsId(false); setParticipantId("");
    notified.current = false;
  };

  const close = () => {
    // Closing early with × must still hand the grant over, or the user is
    // left on a paywall they have already redeemed their way past.
    if (done) notifyOnce();
    reset();
    onClose?.();
  };

  const submit = async () => {
    const clean = code.trim().toUpperCase();
    if (!clean) { setError(REASON_MSG.empty); return; }
    const pid = participantId.trim();
    if (needsId && !pid) { setError(tr("Enter your participant ID.")); return; }
    setBusy(true); setError("");
    const res = await redeemProCode(clean, needsId ? pid : null);
    setBusy(false);
    if (res.success) {
      setGranted({ cohort: res.cohort, expiresAt: res.expiresAt, already: res.reason === "already_redeemed" });
      setDone(true);
      // Show the confirmation first, then refresh. The refresh is what takes
      // the paywall down, and on the paywall it takes this sheet with it.
      //
      // Not setTimeout(close): that would capture close from THIS render, where
      // done is still false, so it would skip the notify and strand the user.
      setTimeout(() => { notifyOnce(); reset(); onClose?.(); }, 2200);
    } else if (res.reason === "participant_id_required") {
      setNeedsId(true);
    } else {
      setError(REASON_MSG[res.reason] || REASON_MSG.failed);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, backgroundColor: paper.warm }}
      >
        <View style={{ flex: 1, padding: 28, paddingTop: 56 }}>
          <TouchableOpacity onPress={close} style={{ alignSelf: "flex-end", padding: 4 }}>
            <Text style={{ fontSize: 26, color: ink.mid, lineHeight: 26 }}>×</Text>
          </TouchableOpacity>

          {done ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontFamily: FF.display, fontSize: 30, color: ink.deep, marginBottom: 8 }}>
                {tr("You're Pro 🎉")}
              </Text>
              <Text style={{ fontFamily: FF.body, fontSize: 14, color: ink.mid, textAlign: "center" }}>
                {/* already_redeemed carries no expiry — the server only knows
                    this user holds the code, not the grant's current date — and
                    grantedFor(null) means PERMANENT. Saying "doesn't expire" to
                    someone on a 50-day study grant would be false. */}
                {granted?.already ? tr("You've already redeemed this code — your access is unchanged.") : grantedFor(granted?.expiresAt)}
              </Text>
              {!!granted?.cohort && (
                <Text style={{
                  fontFamily: FF.kicker, fontSize: 9.5, color: earn.sage,
                  letterSpacing: 2, marginTop: 14, textAlign: "center",
                }}>
                  {String(granted.cohort).toUpperCase()}
                </Text>
              )}
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FF.kicker, fontSize: 10, color: earn.sage, letterSpacing: 2.4, marginBottom: 8 }}>
                {tr("HAVE A CODE?")}
              </Text>
              <Text style={{ fontFamily: FF.display, fontSize: 28, color: ink.deep, marginBottom: 8 }}>
                {tr("Redeem a code")}
              </Text>
              <Text style={{ fontFamily: FF.body, fontSize: 14, color: ink.mid, marginBottom: 28, lineHeight: 20 }}>
                {needsId ? tr("This code is for a research study. Enter the participant ID your study team gave you.") : tr("Enter the code you were given by your programme or by the Drift team to unlock Drift Pro.")}
              </Text>

              <TextInput
                value={code}
                onChangeText={(t) => {
                  setCode(t.replace(/\s/g, "").toUpperCase().slice(0, 64));
                  // A different code may not be a study code.
                  if (needsId) { setNeedsId(false); setParticipantId(""); }
                }}
                placeholder={tr("ENTER CODE")}
                placeholderTextColor={ink.faint}
                autoCapitalize="characters"
                autoCorrect={false}
                autoFocus={!needsId}
                editable={!busy}
                returnKeyType="done"
                onSubmitEditing={submit}
                style={{
                  backgroundColor: paper.card,
                  borderWidth: 1.5, borderColor: error ? "#D33A4B" : ink.border,
                  borderRadius: 12, paddingVertical: 16, paddingHorizontal: 16,
                  fontSize: 18, letterSpacing: 2, color: ink.deep, textAlign: "center",
                }}
              />
              {needsId && (
                <TextInput
                  value={participantId}
                  onChangeText={(t) => setParticipantId(t.replace(/\s/g, "").slice(0, 32))}
                  placeholder={tr("PARTICIPANT ID")}
                  placeholderTextColor={ink.faint}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={submit}
                  style={{
                    marginTop: 12,
                    backgroundColor: paper.card,
                    borderWidth: 1.5, borderColor: error ? "#D33A4B" : ink.border,
                    borderRadius: 12, paddingVertical: 16, paddingHorizontal: 16,
                    fontSize: 18, letterSpacing: 2, color: ink.deep, textAlign: "center",
                  }}
                />
              )}
              {!!error && (
                <Text style={{ color: "#D33A4B", fontSize: 13, marginTop: 10, textAlign: "center" }}>{error}</Text>
              )}

              <TouchableOpacity
                onPress={submit}
                disabled={busy || !code.trim()}
                style={{
                  marginTop: 22,
                  backgroundColor: code.trim() && !busy ? earn.deep : paper.sand,
                  paddingVertical: 16, borderRadius: 14, alignItems: "center",
                  ...(code.trim() && !busy ? fx.glow : null),
                }}
              >
                {busy
                  ? <ActivityIndicator color={earn.deep} />
                  : <Text style={{ fontFamily: FF.bodyMed, fontSize: 15, color: !code.trim() ? ink.mid : dark ? "#0A1230" : "#FFFFFF" }}>{tr("Redeem")}</Text>}
              </TouchableOpacity>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
