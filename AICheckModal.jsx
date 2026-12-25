/**
 * AICheckModal.jsx
 * AI task verification via the Supabase Edge Function proxy.
 * The OpenAI key never touches this client — it lives in Supabase secrets.
 * Rate limits (5/hour, 20/day) are enforced server-side.
 *
 * Three proof channels: a written account, a photo, or a short video. Video is
 * the strong one — the server will accept a video as evidence of a COUNT
 * ("10 push-ups") and will not accept a single photo for the same claim, since
 * a still can show someone in position but never how many times.
 *
 * The countdown below is a courtesy, not a control. The real gate lives in
 * verify-task, which reads created_at off the database row; this just spares
 * the user a round-trip to be told to wait.
 */
import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, StyleSheet, Dimensions,
  ScrollView, Modal, Alert, Image, KeyboardAvoidingView, Platform,
} from "react-native";
import { supabase } from "./supabase";
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { FF, FIRE, getTheme } from "./theme";
import { Press, RollingTime, rise, settle } from "./Motion";
import Tip, { useTip } from "./Tip";
import { Spinner } from "./Skeleton";
import { CloseIcon, CameraIcon, ImageIcon, CheckIcon, ChatIcon, VideoIcon } from "./Icons";
import { rateLimited } from "./apiGuards";
import {
  bundleFrames, preparePhoto, prepareVideo, videoSupported, photoSupported,
  VIDEO_MAX_SECONDS,
} from "./proofMedia";
import { getRecording } from "./recordings";
import { Timelapse } from "./Recordings";

import { tr, getLanguage } from "./i18n";

// ── Attempt to import expo-image-picker ───────────────────────
let ImagePicker = null;
try { ImagePicker = require("expo-image-picker"); } catch {}

// Public Wi-Fi (gyms, cafés, campuses) is the single most common cause of this
// failing while the phone insists it's online: the captive portal accepts the
// association, shows full bars, and then silently drops or hijacks HTTPS to
// hosts it hasn't whitelisted. iOS keeps routing over Wi-Fi because it looks
// connected, so cellular never takes over. Naming that beats "check your
// connection", which is the one thing the user has already verified.
const NO_REACH_MSG =
  tr("Couldn't reach the AI service. If you're on public Wi-Fi (a gym, café or campus network), it may be blocking Drift — turn Wi-Fi off to use cellular and try again.");

// How long we'll wait for the edge function before giving up. The server aims
// to answer within ~45s; past 55s the request is not going to land, and
// without this the platform default leaves the spinner up indefinitely on a
// half-open connection — which is what a captive portal produces.
//
// Raised from 50s because verification is now three model calls (transcribe,
// then judge, plus the capturability pre-flight) instead of two, and a video
// bundle is five images to read rather than one.
const INVOKE_TIMEOUT_MS = 58_000;

// Must match requiredWaitMs() in supabase/functions/verify-task/index.ts. If
// these drift apart the countdown lies, so they are stated in both places
// deliberately rather than shipped from the server per-task.
const GATE_FRACTION = 0.5;
const GATE_MIN_MS   = 60_000;
const GATE_MAX_MS   = 120 * 60_000;
const requiredWaitMs = (minutes) =>
  Math.min(GATE_MAX_MS, Math.max(GATE_MIN_MS, (Number(minutes) || 0) * 60_000 * GATE_FRACTION));

const mmss = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
           : `${m}:${String(s).padStart(2, "0")}`;
};

/**
 * Reject if `promise` hasn't settled in `ms`.
 *
 * supabase-js has no per-invoke timeout, and React Native's underlying fetch
 * will happily sit on a connection that was accepted but never answered — the
 * exact failure a captive portal produces. Without this the user watches a
 * spinner until they force-quit, which is what "restarting didn't help" looks
 * like from the inside.
 */
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      const e = new Error("Request timed out");
      e.name = "AbortError";
      reject(e);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const autoSent = new Set(); // task ids whose recording has been sent for them

// ── Main Modal Component ──────────────────────────────────────
export default function AICheckModal({ visible, task, onVerified, onCancel, dark = false }) {
  const theme = getTheme(dark);

  const scroller = useRef(null);
  const tip = useTip("tip_proof");
  const [gap, setGap] = useState(0);
  const [typing, setTyping] = useState(false);
  const [proofText, setProofText] = useState("");
  const [photo,     setPhoto]     = useState(null); // { uri, base64 } | null
  const [video,     setVideo]     = useState(null); // { uri, frames, durationSec } | null
  const [preparing, setPreparing] = useState("");   // progress label while encoding
  const [loading,   setLoading]   = useState(false);
  const [result,    setResult]    = useState(null); // { verified, confidence, message } | null
  const [rateLimitMsg, setRateLimitMsg] = useState("");
  const [nowMs,     setNowMs]     = useState(() => Date.now());
  // The verifier asked for one clarification instead of rejecting. Holding a
  // question here means an ambiguous-but-honest submission gets a way through
  // rather than a flat no — which is the failure mode that actually costs a
  // real user their credits.
  const [question,  setQuestion]  = useState("");
  const [answer,    setAnswer]    = useState("");

  // ── The unlock countdown ───────────────────────────────────
  // A task can't be proven the instant it's created. Anchored on createdAt,
  // which the server also holds — if the local field is missing (a task
  // created before this shipped, or one not yet round-tripped), we treat the
  // gate as open here and let the server be the one to say no. Guessing
  // "locked" locally on missing data would strand old tasks permanently.
  const createdMs = task?.createdAt ? Date.parse(task.createdAt) : NaN;
  const gateMs    = requiredWaitMs(task?.minutes);
  // Tasks logged after the fact have nothing to wait for — the work predates
  // the row. The server agrees (it reads logged_retroactively off the task),
  // so showing a countdown here would be a lie the server wouldn't enforce.
  const retro     = !!task?.loggedRetroactively;
  const unlocksAt = !retro && Number.isFinite(createdMs) ? createdMs + gateMs : null;
  const remaining = unlocksAt ? Math.max(0, unlocksAt - nowMs) : 0;
  const locked    = remaining > 0;

  useEffect(() => {
    if (!visible || !locked) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [visible, locked]);

  useEffect(() => {
    if (!visible) {
      setProofText(""); setPhoto(null); setVideo(null); setResult(null);
      setLoading(false); setPreparing(""); setRateLimitMsg("");
      setQuestion(""); setAnswer("");
    } else {
      setNowMs(Date.now());
    }
  }, [visible]);

  // A session they filmed is its own proof: load it and send it straight away.
  const [autoSend, setAutoSend] = useState(false);
  useEffect(() => {
    if (!visible || !task?.id) return;
    let gone = false;
    (async () => {
      const recording = await getRecording(task.id).catch(() => null);
      if (gone || !recording) return;
      setPreparing(tr("Reading your clip…"));
      const out = await bundleFrames(recording.samples);
      if (gone) return;
      setPreparing("");
      if (out.error) return;
      setVideo({ recording, frames: out.frames, durationSec: (Number(task.minutes) || 1) * 60 });
      // Once only: reopening after a "no" must not spend another check on it.
      if (!autoSent.has(task.id)) { autoSent.add(task.id); setAutoSend(true); }
    })();
    return () => { gone = true; };
  }, [visible, task?.id]);
  useEffect(() => {
    if (!autoSend || !video || locked) return;
    setAutoSend(false);
    submit();
  }, [autoSend, video, locked]);

  // ── Media capture ────────────────────────────────────────────
  const needPicker = () => {
    if (!ImagePicker) {
      Alert.alert(tr("Not available"), tr("Run: npx expo install expo-image-picker"));
      return true;
    }
    return false;
  };

  const acceptPhoto = async (asset) => {
    setPreparing(tr("Preparing photo…"));
    try {
      const out = await preparePhoto(asset.uri);
      if (out.error === "unsupported") {
        Alert.alert(tr("Not available"), tr("Image processing isn't installed in this build. Use text or video proof."));
        return;
      }
      if (out.error) {
        Alert.alert(tr("Photo too large"), tr("Couldn't compress that photo enough. Try another shot."));
        return;
      }
      setVideo(null);
      setPhoto({ uri: asset.uri, base64: out.base64 });
    } finally {
      setPreparing("");
    }
  };

  const pickPhoto = async () => {
    if (needPicker()) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") { Alert.alert(tr("Permission denied"), tr("Allow photo access in Settings.")); return; }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.6,
      base64: false,
      exif: false,
    });
    if (!res.canceled && res.assets?.[0]) await acceptPhoto(res.assets[0]);
  };

  const takePhoto = async () => {
    if (needPicker()) return;
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") { Alert.alert(tr("Permission denied"), tr("Allow camera in Settings.")); return; }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.6, base64: false });
    if (!res.canceled && res.assets?.[0]) await acceptPhoto(res.assets[0]);
  };

  const recordVideo = async () => {
    if (needPicker()) return;
    if (!videoSupported()) {
      Alert.alert(
        tr("Video proof needs a new build"),
        tr("Run: npx expo install expo-video-thumbnails, then rebuild the app. Photo and written proof still work.")
      );
      return;
    }
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") { Alert.alert(tr("Permission denied"), tr("Allow camera in Settings.")); return; }

    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ["videos"],
      videoMaxDuration: VIDEO_MAX_SECONDS,
      // Low quality on purpose. We only ever send sampled stills, so recording
      // at 4K costs the user storage and us extraction time for pixels that
      // get thrown away.
      videoQuality: ImagePicker.UIImagePickerControllerQualityType?.Low ?? 2,
      quality: 0.5,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];

    setPreparing(tr("Reading your clip…"));
    try {
      const out = await prepareVideo(asset.uri, asset.duration, (done, total) =>
        setPreparing(tr("Reading your clip… {{done}}/{{total}}", { done, total }))
      );
      if (out.error === "unsupported") {
        Alert.alert(tr("Video proof needs a new build"), tr("Rebuild with expo-video-thumbnails installed."));
        return;
      }
      if (out.error === "too_long") {
        Alert.alert(tr("Clip too long"), tr("Keep it under {{VIDEO_MAX_SECONDS}} seconds — that's plenty to show the work.", { VIDEO_MAX_SECONDS }));
        return;
      }
      if (out.error === "file_too_large") {
        Alert.alert(tr("Clip too heavy"), tr("That recording is enormous. Record a shorter clip and try again."));
        return;
      }
      if (out.error === "no_frames") {
        Alert.alert(tr("Couldn't read that clip"), tr("No frames came out of it. Try recording again."));
        return;
      }
      if (out.error) {
        Alert.alert(tr("Clip too heavy"), tr("Couldn't compress that clip down far enough. Record a shorter one."));
        return;
      }
      setPhoto(null);
      setVideo({ uri: asset.uri, frames: out.frames, durationSec: out.durationSec });
    } finally {
      setPreparing("");
    }
  };

  // ── Submit to Supabase Edge Function ─────────────────────────
  // All AI calls happen server-side in the verify-task edge function.
  // There is no client-side OpenAI path in any build.

  const submit = async ({ answering = false } = {}) => {
    if (locked) return;
    if (answering && !answer.trim()) {
      Alert.alert(tr("Add an answer"), tr("Answer the question to finish verifying."));
      return;
    }
    if (!answering && !proofText.trim() && !photo && !video) {
      Alert.alert(tr("Add proof"), tr("Write what you did, or capture a photo or video."));
      return;
    }
    setLoading(true);
    setRateLimitMsg("");
    try {
      // Try the Supabase Edge Function. Read the JSON body even on non-2xx so
      // we can distinguish 402 (paywall) from 425 (too early) from 429 (rate
      // limit) from 500 (broken).
      let body = null;
      let status = 0;
      let invokeErr = null;
      try {
        const res = await rateLimited("ai_verify", { limit: 8, windowMs: 60 * 60_000 }, () =>
          withTimeout(
            supabase.functions.invoke("verify-task", {
              body: {
                // taskId is the real contract: the server reads the title,
                // duration and creation time off the row, because anything sent
                // from here is a field it would have to distrust.
                taskId:      task.id,
                // taskTitle/durationMins are ONLY here for the deploy window.
                // The old verify-task reads them and 400s without them, so a
                // build that shipped before the function was deployed would
                // break AI Check for everyone who updated — the mirror image of
                // deploying the function before the build ships. Sending both
                // shapes means the two can be released in either order.
                //
                // The new function ignores these entirely, so they weaken
                // nothing. Delete them once the new function is live everywhere.
                taskTitle:    task.title,
                durationMins: task.minutes,
                locale:       getLanguage(),
                proofText:   proofText.trim() || undefined,
                // Answering a question resends NO media: the server rehydrates
                // its own earlier reading of the image from proof_summary, so
                // the round trip is one cheap text call instead of a second
                // vision pass over a photo it already described.
                imageBase64: answering ? undefined : (photo?.base64 || undefined),
                frames:      answering ? undefined : (video?.frames || undefined),
                videoMeta:   !answering && video
                  ? { durationSec: video.durationSec, frameCount: video.frames.length, timelapse: !!video.recording }
                  : undefined,
                followUpAnswer: answering ? answer.trim() : undefined,
                // So the free plan's daily allowance resets at the user's
                // midnight, not UTC's. Minutes, UTC minus local.
                tzOffsetMin: new Date().getTimezoneOffset(),
              },
            }),
            INVOKE_TIMEOUT_MS
          )
        );
        body = res.data;
        invokeErr = res.error;

        // On a non-2xx, functions-js throws FunctionsHttpError and returns
        // `{ data: null, error, response }` — where BOTH `res.response` and
        // `error.context` are the raw Response. There is no `.context.response`
        // wrapper; looking for one meant this never found a body, so every
        // error below 500 fell through to the generic "the AI service rejected
        // the request (error N)" alert. The server's actual reason — and the
        // 402 / 425 / 429 / follow-up-question branches that all read `body` —
        // were unreachable. That is what turned a plain "update Drift" into an
        // unexplained 400.
        //
        // The SDK does NOT read the body before throwing, so .json() here is
        // the first and only read.
        const errRes = res.response || res.error?.context || null;
        const isResponse = !!errRes && typeof errRes.json === "function";

        status = (isResponse ? errRes.status : res.error?.context?.status) ||
                 (body && !res.error ? 200 : 0);

        if (res.error && isResponse) {
          try { body = await errRes.json(); } catch {}
        }
      } catch (e) {
        invokeErr = e;
      }

      // Only while the server's one-task limit is still switched on
      // (app_config.enforce_pro_gating); the app itself has no limit.
      if (body?.error === "free_limit" || body?.error === "subscription_required" || status === 402) {
        Alert.alert(tr("Can't verify this"), tr("This task can't be verified right now."), [{ text: tr("OK"), onPress: onCancel }]);
        return;
      }

      // Too early. The server's clock is the one that counts — if it says wait,
      // resynchronise the local countdown to its number rather than arguing.
      if (body?.error === "too_early" || status === 425) {
        const secs = Number(body?.secondsRemaining) || 0;
        if (secs > 0) setNowMs(Date.now() - Math.max(0, gateMs - secs * 1000));
        Alert.alert(tr("Not yet"), body?.message || tr("Give this task a bit more time before proving it."));
        return;
      }

      // Verified before, but the app closed (or was closed) before it counted.
      if (body?.error === "already_verified") { onVerified(); return; }

      // Burned through the per-task attempts, or a row we can't check.
      if (body?.error === "too_many_attempts" ||
          body?.error === "task_not_found" || body?.error === "task_untimed") {
        Alert.alert(tr("Can't verify this"), body?.message || tr("This task can't be verified right now."), [
          { text: tr("OK"), onPress: onCancel },
        ]);
        return;
      }

      // Client predates the taskId contract (shouldn't happen — the force
      // update gate should have caught it — but say something useful if it does).
      if (body?.error === "question_expired") {
        setQuestion(""); setAnswer("");
        Alert.alert(tr("That timed out"), body?.message || tr("Submit your proof again."));
        return;
      }

      if (body?.error === "task_id_required") {
        Alert.alert(tr("Update needed"), body?.message || tr("Update Drift to use AI Check."));
        return;
      }

      // Rate limit. Also keyed on the raw 429 — when supabase-js has already
      // consumed the error body we get a status and no body, and reporting
      // that as a connection failure is what made a plain rate-limit look
      // like being offline.
      if (body?.error === "rate_limit" || status === 429) {
        setRateLimitMsg(body?.message || tr("You've hit the AI Check limit for now. Try again a bit later."));
        return;
      }

      // OpenAI-side error (network, model down, image rejected)
      if (body?.error === "ai_error" || body?.error === "ai_unreachable" || body?.error === "task_lookup_failed") {
        Alert.alert(tr("Verification failed"), body.message || tr("The AI service is having trouble. Please try again."));
        return;
      }

      // The verifier wants one more thing before deciding. Deliberately NOT
      // rendered as a rejection: it doesn't burn an attempt server-side, and
      // showing a red "NOT VERIFIED" for what is really a follow-up would
      // teach people the check is hostile.
      if (body && !body.error && body.question) {
        setQuestion(body.question);
        setAnswer("");
        return;
      }

      // Success
      if (body && !body.error && (body.verified !== undefined)) {
        setQuestion("");
        setResult(body);
        return;
      }

      // Edge function returned an unexpected response — surface it
      if (body?.error) {
        Alert.alert(tr("Verification failed"), tr("Server: {{error}}{{p}}", { error: body.error, p: body.message ? ` — ${body.message}` : "" }));
        return;
      }
      if (invokeErr) {
        // Dev-only: log the bare minimum (no body, no PII)
        if (__DEV__) console.warn("[AI Check] edge failure status", status);
        // A status means the request REACHED the server and it answered — so
        // never blame the user's connection here. Saying "check your
        // connection" for a 500 sends people to reboot their router over a
        // server-side fault, which is exactly the wrong place to look.
        Alert.alert(
          tr("Verification failed"),
          status >= 500 ? tr("The AI service is having trouble right now. Try again in a moment.") : status > 0 ? tr("The AI service rejected the request (error {{status}}). Try again, or use text-only proof.", { status }) : NO_REACH_MSG
        );
        return;
      }

      // Truly empty response — surface a generic error (no direct call)
      Alert.alert(tr("Verification failed"), tr("Unexpected response from the AI service."));
    } catch (e) {
      const raw = (e?.message || "").toLowerCase();
      // The client-side rate limiter throws with code "rate_limited" — surface
      // that as a rate limit, not a bogus "check your connection".
      if (e?.code === "rate_limited" || raw.includes("too many attempts")) {
        setRateLimitMsg(e?.message || tr("You've done a lot of AI Checks. Try again in a little while."));
        return;
      }
      let msg = NO_REACH_MSG;
      if (e?.name === "AbortError" || raw.includes("aborted") || raw.includes("timeout")) {
        msg = tr("The AI check timed out. This often means the Wi-Fi you're on is blocking Drift — try turning Wi-Fi off to use cellular, then retry.");
      } else if (raw.includes("network") || raw.includes("fetch") || raw.includes("failed to send")) {
        msg = NO_REACH_MSG;
      }
      Alert.alert(tr("Verification failed"), msg);
    } finally {
      setLoading(false);
    }
  };

  if (!task) return null;

  const busy = loading || !!preparing;
  // The server checks a task once, so leaving a "Verified" screen has to count
  // as accepting it. Cancelling there would strand the task for good.
  const dismiss = result?.verified ? onVerified : onCancel;

  const { ink, paper, earn } = theme;
  const onPrimary = dark ? "#0A1230" : "#FFFFFF";

  const field = {
    backgroundColor: paper.card, borderRadius: 26, padding: 18, paddingTop: 16, color: ink.deep,
    fontFamily: FF.body, fontSize: 16, lineHeight: 23, minHeight: 116, textAlignVertical: "top",
  };
  const note = { fontFamily: FF.body, fontSize: 14, lineHeight: 20, color: ink.mid };
  const placeholder = ink.faint;
  const passed = !!result?.verified;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={dismiss}>
      {/* The page sheet starts below the top of the screen, which the avoiding
          view can't see, so that gap is measured and handed to it. */}
      <View style={{ flex: 1, backgroundColor: paper.warm }} onLayout={(e) => setGap(Math.max(0, Dimensions.get("window").height - e.nativeEvent.layout.height))}>
      <KeyboardAvoidingView style={{ flex: 1 }} keyboardVerticalOffset={gap} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView
          keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false} ref={scroller}
          contentContainerStyle={{ flexGrow: 1, padding: 22, paddingTop: 26, paddingBottom: 40 }}
        >
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 14, marginBottom: 22 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FF.display, fontSize: 32, lineHeight: 37, letterSpacing: -1, color: ink.deep }}>
                {passed ? tr("Verified") : tr("Show what you did")}
              </Text>
              <Text style={[note, { fontSize: 16, marginTop: 4 }]}>{task.title}</Text>
            </View>
            <Press onPress={dismiss} accessibilityLabel={tr("Close")} hitSlop={10} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: paper.sand, alignItems: "center", justifyContent: "center" }}>
              <CloseIcon size={17} color={ink.deep} strokeWidth={2.4} />
            </Press>
          </View>

          {!!rateLimitMsg && (
            <View style={{ backgroundColor: theme.danger.bg, borderRadius: 22, padding: 16, marginBottom: 16 }}>
              <Text style={[note, { color: theme.danger.fg }]}>{rateLimitMsg}</Text>
            </View>
          )}

          {/* Shown instead of the form: there is nothing useful to do until it
              expires, and filling the form in only to be refused would be worse. */}
          {!result && locked && (
            <View style={{ alignItems: "center", paddingTop: 40 }}>
              <RollingTime seconds={remaining / 1000} size={58} color={ink.deep} />
              <Text style={[note, { textAlign: "center", marginTop: 16, marginBottom: 20 }]}>
                {tr("This is a {{minutes}}-minute task, so proof opens {{mmss}} after you add it. Go do it — we'll be here.", { minutes: task.minutes, mmss: mmss(gateMs) })}
              </Text>
              <Quiet dark={dark} label={tr("Close")} onPress={onCancel} />
            </View>
          )}

          {/* One clarifying question, in place of a rejection. */}
          {!result && !locked && !!question && (
            <Reanimated.View entering={rise(0)}>
              <Text style={{ fontFamily: FF.bodyBold, fontSize: 20, lineHeight: 27, color: ink.deep, marginBottom: 16 }}>{question}</Text>
              <TextInput
                value={answer} onChangeText={setAnswer} placeholder={tr("Your answer…")} placeholderTextColor={placeholder}
                multiline maxLength={1000} autoFocus style={[field, { marginBottom: 14 }]}
              />
              <Primary dark={dark} label={tr("Send answer")} onPress={() => submit({ answering: true })} disabled={busy} waiting={loading} />
              <Text style={[note, { textAlign: "center", marginTop: 12 }]}>
                {tr("This doesn't count as an attempt — we just need one detail to be sure.")}
              </Text>
            </Reanimated.View>
          )}

          {!result && !locked && !question && (
            <>
              {photo ? (
                <Reanimated.View entering={rise(0)} style={{ marginBottom: 14 }}>
                  <View style={{ borderRadius: 30, overflow: "hidden" }}>
                    <Image source={{ uri: photo.uri }} style={{ width: "100%", height: 300 }} />
                    {loading && <ScanLine height={300} />}
                  </View>
                  {!loading && <Quiet dark={dark} label={tr("Remove photo")} onPress={() => setPhoto(null)} />}
                </Reanimated.View>
              ) : video?.recording ? (
                <Reanimated.View entering={rise(0)} style={{ marginBottom: 14 }}>
                  <View style={{ borderRadius: 30, overflow: "hidden", height: 380, backgroundColor: paper.sand }}>
                    <Timelapse recording={video.recording} style={StyleSheet.absoluteFill} />
                    {loading && <ScanLine height={380} />}
                  </View>
                  {!loading && <Quiet dark={dark} label={tr("Use other proof")} onPress={() => setVideo(null)} />}
                </Reanimated.View>
              ) : video ? (
                <Reanimated.View entering={rise(0)} style={{ marginBottom: 14 }}>
                  <View style={{ borderRadius: 30, overflow: "hidden", backgroundColor: "#2450F0", height: 170, alignItems: "center", justifyContent: "center", gap: 10 }}>
                    <VideoIcon size={44} color="#FFFFFF" strokeWidth={2} />
                    <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: "#FFFFFF" }}>
                      {tr("{{durationSec}}s clip · {{length}} frames sent for review", { durationSec: video.durationSec, length: video.frames.length })}
                    </Text>
                    {loading && <ScanLine height={170} />}
                  </View>
                  {!loading && <Quiet dark={dark} label={tr("Remove video")} onPress={() => setVideo(null)} />}
                </Reanimated.View>
              ) : (
                <>
                  <View style={{ flexDirection: "row", gap: 12, marginBottom: 12 }}>
                    <Capture dark={dark} disabled={busy} label={tr("Take a photo")} Icon={CameraIcon} onPress={takePhoto} color="#2450F0" fg="#FFFFFF" />
                    <Capture dark={dark} disabled={busy} label={tr("Record a video")} Icon={VideoIcon} onPress={recordVideo} color={FIRE.main} fg={FIRE.onFire} />
                  </View>
                  <View style={{ flexDirection: "row", marginBottom: 14 }}>
                    <Capture dark={dark} disabled={busy} wide label={tr("Choose from library")} Icon={ImageIcon} onPress={pickPhoto} color={paper.sand} fg={ink.deep} />
                  </View>
                </>
              )}

              <TextInput
                value={proofText} onChangeText={setProofText}
                onFocus={() => { setTyping(true); setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 280); }} onBlur={() => setTyping(false)}
                placeholder={tr("Describe how you completed \"{{title}}\"...", { title: task.title })} placeholderTextColor={placeholder}
                multiline maxLength={1000} style={[field, { marginBottom: 16 }]}
              />

              {!!preparing && (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 14 }}>
                  <Spinner size={16} color={ink.mid} />
                  <Text style={note}>{preparing}</Text>
                </View>
              )}
            </>
          )}

          {result && (
            <View style={{ flex: 1, justifyContent: "space-between" }}>
              <View style={{ alignItems: "center", paddingTop: 44 }}>
                <View style={{ alignItems: "center", justifyContent: "center", marginBottom: 28 }}>
                  <Reanimated.View entering={settle()} style={{
                    width: 120, height: 120, borderRadius: 60, alignItems: "center", justifyContent: "center",
                    backgroundColor: passed ? earn.green : theme.danger.bg,
                  }}>
                    {passed ? <CheckIcon size={60} color={onPrimary} strokeWidth={2.6} /> : <CloseIcon size={48} color={theme.danger.fg} strokeWidth={2.6} />}
                  </Reanimated.View>
                </View>
                {!passed && <Text style={{ fontFamily: FF.display, fontSize: 28, letterSpacing: -0.8, color: ink.deep, marginBottom: 10 }}>{tr("Not verified")}</Text>}
                <Text style={{ fontFamily: FF.body, fontSize: 17, lineHeight: 25, color: ink.deep, textAlign: "center" }}>{result.message}</Text>
                {/* The specific gap. "Not verified" with no reason feels arbitrary. */}
                {!passed && !!result.shortfall && (
                  <View style={{ alignSelf: "stretch", backgroundColor: paper.card, borderRadius: 26, padding: 18, marginTop: 20 }}>
                    <Text style={{ fontFamily: FF.bodyBold, fontSize: 15, color: ink.deep, marginBottom: 4 }}>{tr("What was missing")}</Text>
                    <Text style={note}>{result.shortfall}</Text>
                  </View>
                )}
                {/* Finding out you're locked out only when it happens reads as a bug. */}
                {!passed && typeof result.attemptsLeft === "number" && (
                  <Text style={[note, { marginTop: 16 }]}>
                    {result.attemptsLeft > 0
                      ? (result.attemptsLeft === 1 ? tr("1 try left") : tr("{{attemptsLeft}} tries left", { attemptsLeft: result.attemptsLeft }))
                      : tr("No tries left on this task")}
                  </Text>
                )}
              </View>
              <View style={{ marginTop: 28 }}>
                {passed
                  ? <Primary dark={dark} label={tr("Continue")} onPress={onVerified} />
                  : result.attemptsLeft !== 0 && <Primary dark={dark} label={tr("Try again")} onPress={() => setResult(null)} />}
                {!passed && <Quiet dark={dark} label={tr("Cancel")} onPress={onCancel} />}
              </View>
            </View>
          )}
        </ScrollView>
        {/* Docked, so the keyboard can never cover it. */}
        {!result && !locked && !question && (
          <View style={{ paddingHorizontal: 22, paddingTop: 10, paddingBottom: typing ? 12 : 34 }}>
            <Primary dark={dark} label={tr("Check my proof")} onPress={() => submit()} disabled={busy} waiting={loading} />
          </View>
        )}
      </KeyboardAvoidingView>
      {/* What to pick matters: a still can't count reps, and a rejection for
          that feels unfair. Said once. */}
      {!result && !locked && !question && !photo && !video && !loading && (
        <Tip tip={tip} dark={dark} title={tr("Choose your proof")} rows={[
          { Icon: CameraIcon, title: tr("Take a photo"), text: tr("Shows something finished, like homework or a clean room.") },
          { Icon: VideoIcon, title: tr("Record a video"), text: tr("Shows a count, like reps, laps or pages.") },
          { Icon: ChatIcon, title: tr("A few words"), text: tr("For when there's nothing to film.") },
        ]} />
      )}
      </View>
    </Modal>
  );
}

function Capture({ label, Icon, onPress, color, fg, wide, disabled }) {
  return (
    <Press onPress={onPress} disabled={disabled} haptic="Medium" to={0.94} style={{
      flexGrow: 1, flexBasis: 0, minHeight: wide ? 60 : 132, borderRadius: 28, padding: 16, backgroundColor: color, opacity: disabled ? 0.5 : 1,
      flexDirection: wide ? "row" : "column", justifyContent: wide ? "center" : "space-between", alignItems: wide ? "center" : "flex-start", gap: 8,
    }}>
      <Icon size={wide ? 20 : 30} color={fg} strokeWidth={2.1} />
      <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: fg }}>{label}</Text>
    </Press>
  );
}

function Primary({ label, onPress, disabled, waiting, dark }) {
  const fg = dark ? "#0A1230" : "#FFFFFF";
  return (
    <Press onPress={onPress} disabled={disabled} haptic="Medium" style={{ height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: getTheme(dark).earn.deep, opacity: disabled && !waiting ? 0.5 : 1 }}>
      {waiting ? <Spinner size={24} color={fg} /> : <Text style={{ fontFamily: FF.display, fontSize: 17, color: fg }}>{label}</Text>}
    </Press>
  );
}

function Quiet({ label, onPress, dark }) {
  return (
    <Press onPress={onPress} haptic="Soft" style={{ height: 52, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: FF.bodyMed, fontSize: 16, color: getTheme(dark).ink.mid }}>{label}</Text>
    </Press>
  );
}

/** Sweeps over the proof while it's being checked. */
function ScanLine({ height }) {
  const y = useSharedValue(0);
  useEffect(() => { y.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, true); }, [y]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: y.value * (height - 6) }] }));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(7,11,42,0.35)" }]}>
      <Reanimated.View style={[{ height: 6, borderRadius: 3, backgroundColor: FIRE.hot }, a]} />
    </View>
  );
}
