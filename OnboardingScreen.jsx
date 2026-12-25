/**
 * OnboardingScreen.jsx
 * Opal-style onboarding: stats → goals → login
 */
import React, { useState, useRef, useEffect } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet, Dimensions,
  FlatList, ScrollView, StatusBar, TextInput, KeyboardAvoidingView,
  Platform, ActivityIndicator, Alert, Linking, Keyboard, PanResponder, Modal,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase, markSignOutRequested } from "./supabase";
import { useGoogleSignIn } from "./oauthSignIn";
import { AppleSignInButton } from "./appleSignIn";
import { joinFamily, normalizeFamilyCode } from "./family";
import { cached, rateLimited } from "./apiGuards";
import { WaveIcon, CheckIcon, LockIcon, ClipboardIcon, SparkleIcon, UsersIcon } from "./Icons";
import Svg, { Circle as SvgCircle, Path as SvgPath } from "react-native-svg";
import Reanimated, {
  Easing, SlideInDown, interpolate, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming,
} from "react-native-reanimated";
import WelcomeSky from "./WelcomeSky";
import { Press, rise } from "./Motion";
import { useArrived, useOpened } from "./Opening";
import { Sun } from "./Sky";
import { FF } from "./theme";

import { tr, getLanguage } from "./i18n";
const STEP_ICONS = { tasks: ClipboardIcon };

const { width, height } = Dimensions.get("window");
const BG = "#F3F7FE";
const CARD_BG = "#FFFFFF";
const ACCENT = "#2450F0";
const TEXT = "#0E1B3D";
const MUTED = "#55628A";
const FAINT = "#8592B5";
const BORDER = "rgba(14,27,61,0.08)";
const TOP_PAD = Platform.OS === "ios" ? 56 : 34;
const BACK_ROW = 34;
const HAIRLINE = "rgba(14,27,61,0.06)";
const SAGE_LO = "#E0E9FF";
const CLAY = "#2EC27E";

// ─── Dev tools ──────────────────────────────────────────────────────────────
// TEMPORARY. Jump straight into either onboarding flow without wiping the app
// or making a new account. Gated on __DEV__ so it can never reach the App
// Store — flip this to `true` if you need it in a TestFlight/preview build,
// but flip it back before submitting.
export const SHOW_DEV_TOOLS = __DEV__;

function DevButton({ label, onPress }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={{
        borderWidth: 1, borderStyle: "dashed", borderColor: CLAY,
        borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12,
      }}
    >
      <Text style={{ fontFamily: FF.kicker, fontSize: 9, color: CLAY, letterSpacing: 1.4 }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

// ─── Step data ──────────────────────────────────────────────────────────────

const STEPS = [
  { id: "welcome" },
  { id: "how1" },
  { id: "how2" },
  { id: "how3" },
  // Account type is chosen here — PERMANENTLY — before auth. It decides the
  // whole downstream flow: personal → normal signup + questionnaire; parent →
  // signup only (management account); child → passwordless join by family code.
  { id: "account_type" },
  // Auth now comes BEFORE the questionnaire. Users create their account first,
  // then answer the two questions that actually configure the app (which daily
  // tasks to seed, and how strict the Take button is). The old pre-signup
  // profiling questions (usage / wakeup / distractions / age / goals) were
  // dropped — too many questions before signup was driving people away.
  { id: "auth" },
  {
    id: "tasks",
    get question() { return tr("Pick your daily\ntasks"); },
    get subtitle() { return tr("Select tasks you'd do regularly. You can always add more later."); },
    type: "multi",
    options: [
      { id: "make_bed", get label() { return tr("Make your bed"); }, get sub() { return tr("2 min · Start the day right"); } },
      { id: "workout", get label() { return tr("Work out"); }, get sub() { return tr("30 min · Exercise or gym"); } },
      { id: "read", get label() { return tr("Read"); }, get sub() { return tr("20 min · Books or articles"); } },
      { id: "meditate", get label() { return tr("Meditate"); }, get sub() { return tr("10 min · Breathe and reset"); } },
      { id: "journal", get label() { return tr("Journal"); }, get sub() { return tr("10 min · Write your thoughts"); } },
      { id: "walk", get label() { return tr("Go for a walk"); }, get sub() { return tr("15 min · Fresh air"); } },
      { id: "clean", get label() { return tr("Clean / tidy up"); }, get sub() { return tr("15 min · Organize your space"); } },
      { id: "study", get label() { return tr("Study"); }, get sub() { return tr("30 min · Homework or learning"); } },
      { id: "cook", get label() { return tr("Cook a meal"); }, get sub() { return tr("20 min · Eat something real"); } },
      { id: "stretch", get label() { return tr("Stretch"); }, get sub() { return tr("5 min · Loosen up"); } },
      { id: "no_phone_morning", get label() { return tr("No phone for 1 hour"); }, get sub() { return tr("60 min · Morning detox"); } },
      { id: "practice", get label() { return tr("Practice a skill"); }, get sub() { return tr("20 min · Music, art, code, etc."); } },
    ],
  },
];

// ─── Movement ────────────────────────────────────────────────────────────────
// Every step arrives the same way: its pieces rise into place one after another.
const IN_OUT = Easing.bezier(0.6, 0, 0.2, 1);
const LEAVE_MS = 190;
function In({ i = 0, style, children }) {
  return <Reanimated.View entering={rise(i * 1.6)} style={style}>{children}</Reanimated.View>;
}

/** Fades and slides its content out when `leaving` is set (1 forward, -1 back). One per
 *  step, keyed: a shared one would show the old step again for a frame at the swap. */
function Leaves({ leaving, x = -26, y = 0, ms = LEAVE_MS, style, children, ...rest }) {
  const p = useSharedValue(0);
  useEffect(() => { p.value = withTiming(leaving, { duration: ms, easing: Easing.in(Easing.quad) }); }, [leaving, ms, p]);
  const a = useAnimatedStyle(() => ({
    opacity: 1 - Math.abs(p.value),
    transform: [{ translateX: p.value * x }, { translateY: p.value * y }],
  }));
  return <Reanimated.View style={[style, a]} {...rest}>{children}</Reanimated.View>;
}

/** Where you are in sign-up: a small sun travelling along a path. */
const TRACK = 132;
function SunPath({ at }) {
  const p = useSharedValue(at);
  useEffect(() => { p.value = withTiming(at, { duration: 700, easing: IN_OUT }); }, [at, p]);
  const fill = useAnimatedStyle(() => ({ transform: [{ translateX: TRACK * (p.value - 1) }] }));
  const sun = useAnimatedStyle(() => ({ transform: [{ translateX: TRACK * p.value - 21 }] }));
  return (
    <View style={styles.track}>
      <View style={styles.trackClip}><Reanimated.View style={[styles.trackFill, fill]} /></View>
      <Reanimated.View style={[styles.trackSun, sun]}><Sun size={20} /></Reanimated.View>
    </View>
  );
}

// ─── Welcome Screen ──────────────────────────────────────────────────────────

function WelcomeSlide({ onNext, onDevPre, onDevPost }) {
  return (
    <View style={styles.slide}>
      <In><Text style={styles.welcomeLogo}>{tr("DRIFT")}</Text></In>
      <View style={{ flex: 1 }} />
      <In i={1}><Text style={styles.welcomeHeadline}>{tr("Welcome to\nDrift")}</Text></In>
      <In i={2}><Text style={styles.welcomeSub}>
        {tr("Earn your screen time by getting real things done. Your phone unlocks when you do.")}
      </Text></In>
      <In i={3}><Press onPress={onNext} haptic="Medium" style={styles.welcomeBtn}>
        <Text style={styles.welcomeBtnText}>{tr("Get Started")}</Text>
      </Press></In>
      <In i={4}><Text style={[styles.legal, { color: "rgba(255,255,255,0.82)" }]}>{tr("Takes 60 seconds")}</Text></In>

      {SHOW_DEV_TOOLS && (
        <View style={styles.devRow}>
          <DevButton label={tr("DEV · PRE-SIGNUP")} onPress={onDevPre} />
          <DevButton label={tr("DEV · POST-SIGNUP")} onPress={onDevPost} />
        </View>
      )}
    </View>
  );
}

// ─── How It Works Walkthrough ────────────────────────────────────────────────

const HOW_SLIDES = [
  {
    id: "how1",
    Icon: ClipboardIcon,
    get headline() { return tr("Add real tasks"); },
    get body() { return tr("Reading, working out, studying, cooking.\nAnything productive you'd actually do."); },
    get detail() { return tr("Every morning your apps stay locked until you plan your day."); },
  },
  {
    id: "how2",
    Icon: SparkleIcon,
    get headline() { return tr("Earn your time"); },
    get body() { return tr("Do a task, show what you did,\nthen take 15 or 30 minutes."); },
    get detail() { return tr("Your balance ticks down while you use blocked apps. Run out and they lock."); },
  },
  {
    id: "how3",
    Icon: LockIcon,
    get headline() { return tr("Apps lock when\nyou're out"); },
    get body() { return tr("Choose which apps to block.\nDrift enforces it even when closed."); },
    get detail() { return tr("No willpower needed. The system does the hard part."); },
  },
];

const ACircle = Reanimated.createAnimatedComponent(SvgCircle);
const RING = 150, RING_R = 66, RING_C = 2 * Math.PI * RING_R;

/** One dial for all three steps: it fills by a third each time. */
function HowDial({ stepNum }) {
  const p = useSharedValue(0);
  useEffect(() => { p.value = withDelay(120, withTiming((stepNum + 1) / HOW_SLIDES.length, { duration: 900, easing: IN_OUT })); }, [stepNum, p]);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: RING_C * (1 - p.value) }));
  const sun = useAnimatedStyle(() => {
    const a = p.value * 2 * Math.PI - Math.PI / 2;
    return { transform: [{ translateX: Math.cos(a) * RING_R }, { translateY: Math.sin(a) * RING_R }] };
  });
  return (
    <>
      <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
        <SvgCircle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={SAGE_LO} strokeWidth={9} fill={CARD_BG} />
        <ACircle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={CLAY} strokeWidth={9} fill="none" strokeLinecap="round"
          strokeDasharray={[RING_C, RING_C]} animatedProps={arc} transform={`rotate(-90 ${RING / 2} ${RING / 2})`} />
      </Svg>
      <Reanimated.View style={[{ position: "absolute", left: RING / 2 - 25.2, top: RING / 2 - 25.2 }, sun]}><Sun size={24} /></Reanimated.View>
    </>
  );
}

// Stays mounted across the three steps, so the dial carries on while the words change.
function HowItWorksSlide({ slideData, stepNum, onNext }) {
  const [shown, setShown] = useState(slideData);
  const leaving = shown.id === slideData.id ? 0 : 1;
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => setShown(slideData), LEAVE_MS);
    return () => clearTimeout(id);
  }, [slideData, leaving]);
  const words = { leaving, x: 0, y: -10, ms: LEAVE_MS - 30 };
  const n = HOW_SLIDES.indexOf(shown);

  return (
    <View style={styles.slide}>
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", paddingBottom: 40 }}>
        <In style={styles.howDial}>
          <HowDial stepNum={stepNum} />
          <Leaves key={shown.id} {...words}><In><shown.Icon size={44} color={ACCENT} strokeWidth={1.8} /></In></Leaves>
        </In>
        <Leaves key={shown.id} {...words} style={{ alignItems: "center" }}>
          <In i={1}><Text style={styles.howKicker}>{tr("STEP {{p}} OF {{length}}", { p: n + 1, length: HOW_SLIDES.length })}</Text></In>
          <In i={2}><Text style={styles.howHeadline}>{shown.headline}</Text></In>
          <In i={3}><Text style={styles.howBody}>{shown.body}</Text></In>
          <In i={4} style={styles.howDetail}><Text style={styles.howDetailText}>{shown.detail}</Text></In>
        </Leaves>
      </View>

      <In i={4}>
        <Press haptic="Light" style={styles.ctaBtn} onPress={onNext}>
          <Text style={styles.ctaBtnText}>
            {stepNum === HOW_SLIDES.length - 1 ? tr("Let's set you up") : tr("Next")}
          </Text>
        </Press>
      </In>
    </View>
  );
}

// ─── Question Slide ──────────────────────────────────────────────────────────

function QuestionSlide({ step, answers, onToggle, onNext, canContinue, onSkip }) {
  return (
    <View style={styles.slide}>
      <View style={{ flex: 1 }}>
        <In><View style={styles.stepBadge}>
          {(() => {
            const Icon = STEP_ICONS[step.id];
            return Icon ? <Icon size={24} color={ACCENT} /> : null;
          })()}
        </View></In>
        <In i={1}><Text style={styles.question}>{step.question}</Text></In>
        <In i={2}><Text style={styles.questionSub}>{step.subtitle}</Text></In>

        <ScrollView
          style={styles.optionsScroll}
          contentContainerStyle={{ paddingHorizontal: 22 }}
          showsVerticalScrollIndicator={false}
        >
          {step.options.map((opt, i) => {
            const selected = answers[step.id]?.includes(opt.id);
            return (
              <In key={opt.id} i={Math.min(3 + i * 0.6, 6)}><TouchableOpacity
                style={[styles.optionCard, selected && styles.optionCardSelected]}
                onPress={() => onToggle(step.id, opt.id, step.type)}
                activeOpacity={0.75}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                    {opt.label}
                  </Text>
                  {opt.sub ? (
                    <Text style={[styles.optionSub, selected && styles.optionSubSelected]}>
                      {opt.sub}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.check, selected && styles.checkSelected]}>
                  {selected && <CheckIcon size={14} color="#fff" />}
                </View>
              </TouchableOpacity></In>
            );
          })}
        </ScrollView>
      </View>

      <In i={4}>
      <TouchableOpacity
        style={[styles.ctaBtn, !canContinue && styles.ctaBtnDisabled]}
        onPress={canContinue ? onNext : null}
        activeOpacity={canContinue ? 0.8 : 1}
      >
        <Text style={[styles.ctaBtnText, !canContinue && styles.ctaBtnTextOff]}>{tr("Continue")}</Text>
      </TouchableOpacity>
      </In>

      {onSkip && (
        <TouchableOpacity onPress={onSkip} style={styles.skipBtn} activeOpacity={0.6}>
          <Text style={styles.skipText}>{tr("Skip for now")}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ─── Auth Screen ─────────────────────────────────────────────────────────────

// ── Validation helpers ────────────────────────────────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AUTH_ATTEMPT_LIMIT = 5;
const AUTH_ATTEMPT_WINDOW_MS = 15 * 60_000;

function isEmailVerified(user) {
  return !!(user?.email_confirmed_at || user?.confirmed_at);
}

function validatePassword(pw) {
  if (pw.length < 12) return tr("Password must be at least 12 characters.");
  if (pw.length > 72) return tr("Password too long (max 72 characters).");
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw) || !/[^A-Za-z0-9]/.test(pw))
    return tr("Use uppercase, lowercase, a number, and a symbol.");
  if (/^(password|qwerty|letmein|welcome|drift)/i.test(pw) || /123456|password/i.test(pw))
    return tr("Use a less common password.");
  return null;
}

function validateEmail(e) {
  const trimmed = e.trim().toLowerCase();
  if (!trimmed) return tr("Email required.");
  if (trimmed.length > 254) return tr("Email too long.");
  if (!EMAIL_RE.test(trimmed)) return tr("Enter a valid email address.");
  return null;
}

function sanitizeName(n) {
  // Strip control chars and HTML-ish characters
  return n.replace(/[\x00-\x1F\x7F<>{}]/g, "").trim().slice(0, 50);
}

// Username rules: 3–20 chars, letters / digits / underscores, lowercase.
function normalizeUsername(raw) {
  return (raw || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
}

function validateUsername(raw) {
  const u = normalizeUsername(raw);
  if (!u) return tr("Pick a username.");
  if (u.length < 3) return tr("Username must be at least 3 characters.");
  if (u.length > 20) return tr("Username can be at most 20 characters.");
  if (!/^[a-z0-9_]+$/.test(u)) return tr("Use letters, numbers, and underscores only.");
  return null;
}

// ─── Keyboard ────────────────────────────────────────────────────────────────
// iOS says so before the keyboard moves, so the form reflows with it.
const IOS = Platform.OS === "ios";
function useKeyboardUp() {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(IOS ? "keyboardWillShow" : "keyboardDidShow", () => setUp(true));
    const hide = Keyboard.addListener(IOS ? "keyboardWillHide" : "keyboardDidHide", () => setUp(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return up;
}

/** A slide with a form: while typing, everything stays above the keyboard. */
function FormSlide({ keyboardUp, children }) {
  return (
    <KeyboardAvoidingView
      style={[styles.slide, keyboardUp && { paddingBottom: 14 }]}
      behavior={IOS ? "height" : undefined}
      keyboardVerticalOffset={TOP_PAD + BACK_ROW}
    >
      {children}
    </KeyboardAvoidingView>
  );
}

// ─── Form field with focus ring ──────────────────────────────────────────────
// Inputs sit slightly inset on the white form card; focusing lifts them to
// white with a green ring so it's always obvious where you're typing.
function Field({ label, inputRef, style, ...props }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.inputWrap}>
      {label ? <Text style={styles.inputLabel}>{label}</Text> : null}
      <TextInput
        ref={inputRef}
        style={[styles.input, focused && styles.inputFocused, style]}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={FAINT}
        {...props}
      />
    </View>
  );
}

// ─── Social auth provider buttons (Apple + Google) ───────────────────────────
//
// NOT RENDERED. Drift is email-only. Kept intact rather than deleted so
// re-enabling is a one-line change at the (single) call site in AuthSlide, and
// so oauthSignIn.js / appleSignIn.js don't become orphaned dead code.
//
// If you DO re-enable it, two things travel with it:
//   1. Guideline 4.8 requires an equivalent privacy-preserving login alongside
//      Google. That is what the Apple button below is for — ship both or
//      neither, never Google alone.
//   2. EXPO_PUBLIC_GOOGLE_*_CLIENT_ID must reach the BUILD, not just your
//      local .env. Xcode Cloud clones the repo and .env is gitignored, so the
//      IDs have to be injected in ci_post_clone.sh or the block renders null.
function OAuthButtons({ mode, loading, setLoading, setError, onDone, dark = false }) {
  // Google sign-in hook — handles PKCE under the hood
  const google = useGoogleSignIn(async (res) => {
    if (!res || res.cancelled) return;
    if (res.error) {
      setLoading(false);
      setError(prettyAuthError(res.error.message) || tr("Google sign-in failed."));
      return;
    }
    // (Payments removed — everyone is Pro for free; no trial to claim.)
    setLoading(false);
    onDone?.(res.user);
  });

  const handleGoogle = async () => {
    setError("");
    if (loading) return;
    if (!google.isConfigured) {
      setError(tr("Google sign-in isn't configured for this build."));
      return;
    }
    // Detect Expo Go — Google's OAuth no longer accepts exp:// redirect URIs.
    // Users must use a dev client / standalone build.
    const Constants = require("expo-constants").default;
    const isExpoGo = Constants?.appOwnership === "expo" ||
                     Constants?.executionEnvironment === "storeClient";
    if (isExpoGo) {
      setError(tr("Google sign-in requires a dev client build (won't work in Expo Go)."));
      return;
    }
    setLoading(true);
    try {
      await google.promptAsync();
      // setLoading(false) happens in the onSignedIn callback
    } catch (e) {
      setLoading(false);
      setError(e?.message || tr("Google sign-in failed."));
    }
  };

  const handleApple = async (user) => {
    setError("");
    setLoading(false);
    onDone?.(user);
  };
  const handleAppleError = (err) => {
    setLoading(false);
    setError(prettyAuthError(err?.message) || tr("Apple sign-in failed."));
  };

  // No providers available — render nothing
  if (!google.isConfigured) return null;

  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 16, marginBottom: 12, gap: 10 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: BORDER }} />
        <Text style={{ color: FAINT, fontFamily: FF.body, fontSize: 12 }}>{tr("or")}</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: BORDER }} />
      </View>

      {/* Apple — required equivalent login alongside Google (Guideline 4.8) */}
      <AppleSignInButton
        mode={mode}
        dark={dark}
        onDone={handleApple}
        onError={handleAppleError}
        style={{ marginBottom: 10 }}
      />

      {/* Google — Material-style button */}
      <TouchableOpacity
        onPress={handleGoogle}
        disabled={loading || !google.isReady}
        style={{
          height: 54, borderRadius: 16, backgroundColor: CARD_BG,
          borderWidth: 1, borderColor: BORDER,
          alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10,
          opacity: loading ? 0.6 : 1,
        }}
      >
        {loading ? (
          <ActivityIndicator color="#3c4043" />
        ) : (
          <>
            <GoogleGlyph />
            <Text style={{ color: TEXT, fontSize: 15, fontFamily: FF.bodyMed }}>
              {mode === "signup" ? tr("Sign up with Google") : tr("Sign in with Google")}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </>
  );
}

// Tiny inline "G" logo so we don't ship a PNG
function GoogleGlyph() {
  return (
    <View style={{ width: 18, height: 18, alignItems: "center", justifyContent: "center" }}>
      <Text style={{
        fontSize: 16, fontWeight: "700", color: "#4285F4",
        fontFamily: Platform.OS === "ios" ? "Helvetica-Bold" : undefined,
      }}>
        G
      </Text>
    </View>
  );
}

function prettyAuthError(msg) {
  const raw = (msg || "").toLowerCase();
  if (raw.includes("invalid_grant") || raw.includes("nonce"))
    return tr("Sign-in token couldn't be verified. Try again.");
  if (raw.includes("network") || raw.includes("fetch"))
    return tr("Network error. Check your connection.");
  if (raw.includes("disabled") || raw.includes("provider not enabled"))
    return tr("This sign-in method isn't enabled yet. Contact support.");
  return msg || null;
}

function AuthSlide({ onDone, defaultMode = "signup", accountType = "personal", onNewAccount }) {
  const [mode,     setMode]     = useState(defaultMode); // "signup" | "login"
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [loading,  setLoading]  = useState(false);
  const [resending, setResending] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [error,    setError]    = useState("");
  const [notice,   setNotice]   = useState("");
  // When the keyboard is up we hide the social buttons / terms / switch link so
  // they don't crowd the form the user is typing into.
  const keyboardUp = useKeyboardUp();
  const emailRef    = useRef(null);
  const passwordRef = useRef(null);

  // Client-side rate limiting (anti-spam, not a security boundary)
  const resendAttemptsRef = useRef([]);

  async function handleOpenMail() {
    const url = Platform.OS === "ios" ? "message://" : "mailto:";
    const canOpen = await Linking.canOpenURL(url).catch(() => false);
    if (canOpen) {
      await Linking.openURL(url).catch(() => {});
    } else {
      Alert.alert(tr("Open your email"), tr("Open your email app and find your 8-digit Drift code."));
    }
  }

  async function handleVerifyOtp() {
    const cleanEmail = verificationEmail.trim().toLowerCase();
    const code = (verifyCode || "").replace(/\D/g, "").slice(0, 8);
    if (code.length !== 8) { setError(tr("Enter the 8-digit code from your email.")); setNotice(""); return; }
    setError(""); setNotice(""); setVerifying(true);
    try {
      const { data, error: vErr } = await rateLimited(`auth_verify_otp_${cleanEmail}`, { limit: 10, windowMs: 10 * 60_000 }, () =>
        supabase.auth.verifyOtp({ email: cleanEmail, token: code, type: "signup" })
      );
      if (vErr) throw vErr;
      const user = data?.user || data?.session?.user;
      if (!user) throw new Error("Verification failed. Try again.");
      setVerifyCode("");
      onDone(user);
    } catch (e) {
      const raw = (e?.message || "").toLowerCase();
      // Supabase returns a single combined message ("Token has expired or is
      // invalid") for both a wrong code AND an expired one — it doesn't tell us
      // which — so the message must cover both cases.
      if (raw.includes("expired") || raw.includes("invalid") || raw.includes("token") || raw.includes("otp")) {
        setError(tr("That code is incorrect or expired. Double-check it, or tap Resend code for a new one."));
      } else if (raw.includes("network") || raw.includes("fetch")) {
        setError(tr("Network error. Check your connection."));
      } else {
        setError(e?.message || tr("Could not verify. Try again."));
      }
      setNotice("");
    } finally {
      setVerifying(false);
    }
  }

  async function handleResendVerification() {
    const cleanEmail = verificationEmail.trim().toLowerCase();
    const emailErr = validateEmail(cleanEmail);
    if (emailErr) { setError(emailErr); setNotice(""); return; }

    const now = Date.now();
    resendAttemptsRef.current = resendAttemptsRef.current.filter(t => now - t < 60_000);
    if (resendAttemptsRef.current.length >= 3) {
      setError(tr("Too many resend attempts. Wait a minute and try again."));
      setNotice("");
      return;
    }
    resendAttemptsRef.current.push(now);

    setError("");
    setNotice("");
    setResending(true);
    try {
      const { error: resendErr } = await rateLimited("auth_resend_signup", { limit: 3, windowMs: 60_000 }, () =>
        supabase.auth.resend({
          type: "signup",
          email: cleanEmail,
          options: { emailRedirectTo: "drift://auth-callback" },
        })
      );
      if (resendErr) throw resendErr;
      setNotice(tr("Verification email sent again."));
    } catch (e) {
      const raw = (e?.message || "").toLowerCase();
      if (raw.includes("rate") || raw.includes("too many")) {
        setError(tr("Too many resend attempts. Try again in a few minutes."));
      } else if (raw.includes("network") || raw.includes("fetch")) {
        setError(tr("Network error. Check your connection."));
      } else {
        setError(tr("Could not resend the email. Try again."));
      }
      setNotice("");
    } finally {
      setResending(false);
    }
  }

  async function handleSubmit() {
    setError("");
    setNotice("");

    // Validate email
    const cleanEmail = email.trim().toLowerCase();
    const emailErr   = validateEmail(cleanEmail);
    if (emailErr) { setError(emailErr); return; }

    // Validate password. Strength rules apply to signup; existing users may
    // still have older passwords until Supabase policy forces a reset.
    if (!password) { setError(tr("Password required.")); return; }
    if (mode === "signup") {
      const pwErr = validatePassword(password);
      if (pwErr) { setError(pwErr); return; }
    }

    // Validate username (signup only) + availability check
    let cleanUsername = "";
    if (mode === "signup") {
      cleanUsername = normalizeUsername(username);
      const uErr = validateUsername(cleanUsername);
      if (uErr) { setError(uErr); return; }

      // Availability — case-insensitive
      try {
        const { data: taken, error: lookupErr } = await rateLimited("username_check", { limit: 40, windowMs: 60_000 }, () =>
          cached(`username_${cleanUsername}`, 30_000, () =>
            supabase.from("profiles").select("id").ilike("username", cleanUsername).maybeSingle()
          )
        );
        if (lookupErr) throw lookupErr;
        if (taken) { setError(tr("That username is taken. Try another.")); return; }
      } catch {
        setError(tr("Could not check username availability. Try again."));
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        const { data, error: err } = await rateLimited(`auth_signup_${cleanEmail}`, { limit: AUTH_ATTEMPT_LIMIT, windowMs: AUTH_ATTEMPT_WINDOW_MS }, () =>
          supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              username:  cleanUsername,
              full_name: cleanUsername, // keep full_name for backwards-compat
              account_type: accountType, // 'personal' | 'parent' — read by handle_new_user
            },
            emailRedirectTo: "drift://auth-callback",
          },
          })
        );
        if (err) throw err;

        // Supabase does NOT error when the email already has an account (to
        // prevent enumeration). Instead it returns a "success" with a user whose
        // `identities` array is EMPTY. Detect that and block the signup with a
        // clear message instead of silently sending nothing.
        if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setError(tr("An account with that email already exists — switch to Sign in to log in."));
          setNotice("");
          setLoading(false);
          return;
        }

        // Profile row is created by the auth.users trigger (handle_new_user).
        // The trigger handles username collisions automatically by suffixing
        // _2, _3, etc. — so the user always ends up with SOME profile, even
        // if a race occurred. We surface the actual username they got.
        if (data.user) {
          const { data: prof } = await supabase
            .from("profiles").select("username").eq("id", data.user.id).maybeSingle();

          if (prof && prof.username !== cleanUsername) {
            // The trigger had to suffix because another user grabbed the name
            // in the same window. Don't sign them out — just inform them and
            // let them keep the suffixed name (they can change it later).
            setError(
              tr("That username was just taken. You've been assigned @{{username}} for now — ", { username: prof.username }) +
              tr("you can change it from your profile.")
            );
            // Continue with the rest of the flow — don't return early
          }
        }

        // Email confirmation flow (confirmed email setting ON)
        if (!data.session) {
          setVerificationEmail(cleanEmail);
          setError("");
          setNotice("");
          setLoading(false);
          return;
        }

        if (!isEmailVerified(data.user)) {
          markSignOutRequested();
          await supabase.auth.signOut().catch(() => {});
          setVerificationEmail(cleanEmail);
          setError("");
          setNotice(tr("Check your email to verify your account, then sign in again."));
          setLoading(false);
          return;
        }

        // (Payments removed — everyone is Pro for free; no trial to claim.)
        onDone(data.user);
      } else {
        const { data, error: err } = await rateLimited(`auth_signin_${cleanEmail}`, { limit: AUTH_ATTEMPT_LIMIT, windowMs: AUTH_ATTEMPT_WINDOW_MS }, () =>
          supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
          })
        );
        if (err) throw err;
        if (!isEmailVerified(data.user)) {
          markSignOutRequested();
          await supabase.auth.signOut().catch(() => {});
          setVerificationEmail(cleanEmail);
          setError("");
          setNotice(tr("Check your email to verify your account, then sign in again."));
          return;
        }
        onDone(data.user);
      }
    } catch (e) {
      // Map generic Supabase errors to friendlier messages WITHOUT leaking enumeration info
      const raw = (e?.message || "").toLowerCase();
      if (raw.includes("already") || raw.includes("registered") || raw.includes("exists")) {
        setError(tr("An account with that email already exists. Try signing in."));
      } else if (raw.includes("duplicate") || (raw.includes("unique") && raw.includes("username"))) {
        setError(tr("That username is taken. Try another."));
      } else if (raw.includes("invalid") && raw.includes("credential")) {
        setError(tr("Email or password is incorrect."));
      } else if (raw.includes("sending") || (raw.includes("error") && raw.includes("email") && raw.includes("confirmation"))) {
        // "Error sending confirmation email" — the verification email FAILED to
        // send (SMTP/provider problem), so there is nothing in their inbox to
        // check. This used to fall into the "email...confirm" branch below and
        // tell them to check their email, hiding a live outage. Say what is
        // actually true.
        setError(tr("We couldn't send your verification email right now. This is on our end — please try again in a few minutes."));
      } else if (raw.includes("email") && raw.includes("confirm")) {
        setError(tr("Check your email to verify your account, then try signing in again."));
      } else if (raw.includes("network") || raw.includes("fetch")) {
        setError(tr("Network error. Check your connection."));
      } else if (raw.includes("rate") || raw.includes("too many")) {
        setError(tr("Too many attempts. Try again in a few minutes."));
      } else {
        setError(e?.message || tr("Sign-in failed. Try again."));
      }
    } finally {
      setLoading(false);
    }
  }

  if (verificationEmail) {
    return (
      <FormSlide keyboardUp={keyboardUp}>

        <View style={styles.verifyContent}>
          {!keyboardUp && <In><View style={styles.stepBadge}><WaveIcon size={24} color={ACCENT} /></View></In>}
          <In i={1}><Text style={styles.question}>{tr("Enter your code")}</Text></In>
          <In i={2}><Text style={styles.questionSub}>
            {tr("We emailed an 8-digit code to {{verificationEmail}}. Enter it below — or tap the link in that email on this phone.", { verificationEmail })}
          </Text></In>

          <In i={3} style={styles.authForm}>
            <Field
              style={{ textAlign: "center", letterSpacing: 8, fontSize: 24, paddingVertical: 16 }}
              placeholder="00000000"
              value={verifyCode}
              onChangeText={(t) => setVerifyCode(t.replace(/\D/g, "").slice(0, 8))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={8}
              returnKeyType="done"
              onSubmitEditing={handleVerifyOtp}
            />
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            {notice ? <Text style={styles.noticeText}>{notice}</Text> : null}
            <TouchableOpacity onPress={handleOpenMail} style={{ alignSelf: "center", marginTop: 2, padding: 6 }}>
              <Text style={styles.linkText}>{tr("Open my email app")}</Text>
            </TouchableOpacity>
            {/* Auth mail still goes out from Supabase's shared sender, which
                lands in spam often enough that people stall here waiting for
                a code that already arrived. Remove once custom SMTP is set up. */}
            <Text style={[styles.legal, { marginTop: 2 }]}>{tr("No email yet? Check Spam!")}</Text>
          </In>
        </View>

        <TouchableOpacity
          style={[styles.ctaBtn, (verifying || verifyCode.length !== 8) && styles.ctaBtnDisabled]}
          onPress={handleVerifyOtp}
          disabled={verifying || verifyCode.length !== 8}
        >
          {verifying ? <ActivityIndicator color={ACCENT} /> : <Text style={[styles.ctaBtnText, verifyCode.length !== 8 && styles.ctaBtnTextOff]}>{tr("Verify")}</Text>}
        </TouchableOpacity>

        {!keyboardUp && (
        <>
        <TouchableOpacity
          style={[styles.secondaryBtn, resending && styles.ctaBtnBusy]}
          onPress={handleResendVerification}
          disabled={resending}
        >
          {resending ? (
            <ActivityIndicator color={ACCENT} />
          ) : (
            <Text style={styles.secondaryBtnText}>{tr("Resend code")}</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => { setVerificationEmail(""); setMode("login"); setError(""); setNotice(""); }}
          style={{ marginTop: 14, marginBottom: 32, alignItems: "center" }}
        >
          <Text style={styles.switchMode}>{tr("Back to sign in")}</Text>
        </TouchableOpacity>
        </>
        )}
      </FormSlide>
    );
  }

  return (
    <FormSlide keyboardUp={keyboardUp}>
      <ScrollView
        style={styles.optionsScroll}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 28, paddingHorizontal: 22 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {!keyboardUp && <In><View style={styles.stepBadge}><WaveIcon size={24} color={ACCENT} /></View></In>}
        <In key={mode} i={1}><Text style={styles.question}>
          {mode === "signup" ? tr("Create your account") : tr("Welcome back")}
        </Text></In>
        {!keyboardUp && (
          <In key={mode + "-sub"} i={2}><Text style={styles.questionSub}>
            {mode === "signup" ? tr("Your progress saves across devices.") : tr("Sign in to pick up where you left off.")}
          </Text></In>
        )}

        <In i={3} style={styles.authForm}>
          {mode === "signup" && (
            <Field
              label={tr("Username")}
              placeholder={tr("3–20 chars, letters/numbers/_")}
              value={username}
              onChangeText={(t) => setUsername(normalizeUsername(t))}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              onSubmitEditing={() => emailRef.current?.focus()}
              blurOnSubmit={false}
              maxLength={20}
            />
          )}

          <Field
            label={tr("Email")}
            inputRef={emailRef}
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            keyboardType="email-address"
            autoComplete="email"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            blurOnSubmit={false}
            maxLength={100}
          />

          <Field
            label={tr("Password")}
            inputRef={passwordRef}
            placeholder={tr("12+ chars, number, symbol")}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            returnKeyType={mode === "signup" ? "done" : "go"}
            onSubmitEditing={handleSubmit}
            maxLength={72}
          />

          {mode === "signup" && !error && !keyboardUp ? (
            <Text style={styles.authHint}>
              {tr("Email accounts must be verified before Drift unlocks.")}
            </Text>
          ) : null}
        </In>
      </ScrollView>

      {/* Outside the scroller: always in view, and never pushes the form under the button. */}
      {error ? <Text style={[styles.errorText, { textAlign: "center" }]}>{error}</Text> : null}
      <In i={4}>
      <TouchableOpacity
        style={[styles.ctaBtn, loading && styles.ctaBtnBusy]}
        onPress={handleSubmit}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.ctaBtnText}>
            {mode === "signup" ? tr("Create account") : tr("Sign in")}
          </Text>
        )}
      </TouchableOpacity>
      </In>

      {/* Auth is EMAIL ONLY. OAuthButtons (Apple + Google) is deliberately not
          rendered — see the note on the component itself for why and for how to
          turn it back on. Leaving it out explicitly beats the previous state,
          where the buttons happened to disappear in shipped builds only because
          the EXPO_PUBLIC_GOOGLE_* client IDs were missing from CI. That made
          behaviour depend on whether a gitignored .env existed at build time:
          visible-but-broken in Expo Go, absent in TestFlight, and silently back
          the moment anyone wired those vars into Xcode Cloud. */}

      {/* Terms + privacy disclosure shown to anyone creating an account */}
      {!keyboardUp && mode === "signup" && (
        <Text style={{ marginTop: 14, marginHorizontal: 24, textAlign: "center", color: MUTED, fontFamily: FF.body, fontSize: 11, lineHeight: 16 }}>
          {tr("By creating an account you agree to our{{p}}", { p: " " })}
          <Text style={{ color: ACCENT, textDecorationLine: "underline" }}
            onPress={() => require("react-native").Linking.openURL("https://driftproductivity.com/terms/")}>
            {tr("Terms of Use")}
          </Text>{tr("{{p}}and{{p}}", { p: " " })}
          <Text style={{ color: ACCENT, textDecorationLine: "underline" }}
            onPress={() => require("react-native").Linking.openURL("https://driftproductivity.com/privacy/")}>
            {tr("Privacy Policy")}
          </Text>.
        </Text>
      )}

      {!keyboardUp && (
      <TouchableOpacity
        onPress={() => {
          setError("");
          if (mode === "signup") { setMode("login"); return; }
          // Switching to "create account": go pick an account type first (so a
          // returning device isn't locked into a personal-only signup).
          if (onNewAccount) onNewAccount(); else setMode("signup");
        }}
        style={{ marginTop: 14, marginBottom: 32, alignItems: "center" }}
      >
        <Text style={styles.switchMode}>
          {mode === "signup" ? tr("Already have an account? Sign in") : tr("No account yet? Sign up")}
        </Text>
      </TouchableOpacity>
      )}
    </FormSlide>
  );
}

// ─── Account-type selection ──────────────────────────────────────────────────

const ACCOUNT_TYPES = [
  { id: "personal", get label() { return tr("Just me"); }, get sub() { return tr("Earn your own screen time by completing tasks."); } },
  { id: "parent",   get label() { return tr("I'm a parent"); }, get sub() { return tr("Set tasks for your kids and approve their screen time."); } },
  { id: "child",    get label() { return tr("I'm a kid"); }, get sub() { return tr("Join your family with a code from your parent."); } },
];

// ─── Age screen (COPPA) ──────────────────────────────────────────────────────
// Personal accounts are 13+, parent accounts 18+. Neutral by FTC guidance: the
// user picks a month and year with no default and nothing hinting at the
// "right" answer. Nothing is stored except, when someone is too young, a flag
// that keeps the answer from being changed by going back and trying again.
const AGE_GATE_KEY = "drift_age_gate_v1";
const MIN_AGE = { personal: 13, parent: 18 };

function ageFrom(month, year) {
  const now = new Date();
  let age = now.getFullYear() - year;
  if (now.getMonth() + 1 < month) age -= 1;
  return age;
}

function AgeGateModal({ visible, accountType, onPass, onCancel, onChildInstead }) {
  const [month, setMonth] = useState(null);
  const [year, setYear] = useState(null);
  const [blocked, setBlocked] = useState(null); // "personal" | "parent" | null
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 100 }, (_, i) => thisYear - i);
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const monthName = (m) => new Date(2000, m - 1, 1).toLocaleDateString(getLanguage(), { month: "long" });

  useEffect(() => {
    if (!visible) return;
    setMonth(null); setYear(null); setBlocked(null);
    AsyncStorage.getItem(AGE_GATE_KEY).then((v) => {
      try {
        const g = JSON.parse(v || "{}");
        if (g[accountType]) setBlocked(accountType);
      } catch {}
    }).catch(() => {});
  }, [visible, accountType]);

  function confirm() {
    if (!month || !year) return;
    const ok = ageFrom(month, year) >= (MIN_AGE[accountType] || 13);
    if (ok) { onPass(); return; }
    setBlocked(accountType);
    AsyncStorage.getItem(AGE_GATE_KEY).then((v) => {
      let g = {};
      try { g = JSON.parse(v || "{}"); } catch {}
      g[accountType] = true;
      return AsyncStorage.setItem(AGE_GATE_KEY, JSON.stringify(g));
    }).catch(() => {});
  }

  const col = (items, value, set, label) => (
    <FlatList
      style={ageStyles.col} showsVerticalScrollIndicator={false}
      data={items} extraData={value} keyExtractor={String} initialNumToRender={8} windowSize={5}
      getItemLayout={(_, i) => ({ length: AGE_ROW, offset: AGE_ROW * i, index: i })}
      renderItem={({ item: it }) => (
        <TouchableOpacity onPress={() => set(it)} style={[ageStyles.cell, value === it && ageStyles.cellOn]}>
          <Text style={[ageStyles.cellText, value === it && ageStyles.cellTextOn]}>{label(it)}</Text>
        </TouchableOpacity>
      )}
    />
  );

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <View style={ageStyles.wrap}>
        <Reanimated.View entering={SlideInDown.duration(420).easing(Easing.out(Easing.cubic))} style={ageStyles.card}>
          {blocked ? (
            <>
              <Text style={styles.question}>{blocked === "parent" ? tr("Parent accounts are for adults") : tr("Ask a parent to set you up")}</Text>
              <Text style={styles.questionSub}>
                {blocked === "parent"
                  ? tr("A parent or guardian aged 18 or over needs to create the Family account.")
                  : tr("Personal Drift accounts are for people 13 and older. A parent can set up Drift Family, then you join with their code.")}
              </Text>
              <TouchableOpacity style={styles.ctaBtn} onPress={onChildInstead}>
                <Text style={styles.ctaBtnText}>{tr("Join my family with a code")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.skipBtn} onPress={onCancel}>
                <Text style={styles.skipText}>{tr("Back")}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.question}>{tr("When were you born?")}</Text>
              <Text style={styles.questionSub}>{tr("We ask everyone. It isn't saved or shown to anyone.")}</Text>
              <View style={ageStyles.cols}>
                {col(months, month, setMonth, monthName)}
                {col(years, year, setYear, (y) => String(y))}
              </View>
              <TouchableOpacity
                style={[styles.ctaBtn, !(month && year) && styles.ctaBtnDisabled]}
                onPress={confirm}
                activeOpacity={month && year ? 0.8 : 1}
              >
                <Text style={[styles.ctaBtnText, !(month && year) && styles.ctaBtnTextOff]}>{tr("Continue")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.skipBtn} onPress={onCancel}>
                <Text style={styles.skipText}>{tr("Back")}</Text>
              </TouchableOpacity>
            </>
          )}
        </Reanimated.View>
      </View>
    </Modal>
  );
}

const AGE_ROW = 44;
const ageStyles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "rgba(10,16,38,0.35)", justifyContent: "flex-end" },
  card: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 24, paddingBottom: 36, maxHeight: "86%" },
  cols: { flexDirection: "row", gap: 12, height: 260 },
  col: { flex: 1, borderRadius: 16, backgroundColor: "#fff" },
  cell: { height: AGE_ROW, justifyContent: "center", paddingHorizontal: 14 },
  cellOn: { backgroundColor: "#2450F0", borderRadius: 14 },
  cellText: { fontFamily: FF.body, fontSize: 16, color: "#10204A" },
  cellTextOn: { color: "#FFFFFF", fontFamily: FF.bodyMed },
});

function AccountTypeSlide({ selected, onSelect, onNext }) {
  const [ageOpen, setAgeOpen] = useState(false);
  // Kids go straight to joining (they're covered by the parent's consent);
  // everyone else answers the age screen first.
  const proceed = () => {
    if (selected === "personal" || selected === "parent") setAgeOpen(true);
    else onNext();
  };
  return (
    <View style={styles.slide}>
      <View style={{ flex: 1 }}>
        <In><View style={styles.stepBadge}><UsersIcon size={24} color={ACCENT} /></View></In>
        <In i={1}><Text style={styles.question}>{tr("Who's using{{p}}Drift?", { p: "\n" })}</Text></In>
        <In i={2}><Text style={styles.questionSub}>{tr("Pick the one that fits — this can't be changed later.")}</Text></In>
        <ScrollView style={styles.optionsScroll} contentContainerStyle={{ paddingHorizontal: 22 }} showsVerticalScrollIndicator={false}>
          {ACCOUNT_TYPES.map((opt, i) => {
            const sel = selected === opt.id;
            return (
              <In key={opt.id} i={3 + i}><TouchableOpacity
                style={[styles.optionCard, sel && styles.optionCardSelected]}
                onPress={() => onSelect(opt.id)}
                activeOpacity={0.75}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optionLabel, sel && styles.optionLabelSelected]}>{opt.label}</Text>
                  <Text style={[styles.optionSub, sel && styles.optionSubSelected]}>{opt.sub}</Text>
                </View>
                <View style={[styles.check, sel && styles.checkSelected]}>
                  {sel && <CheckIcon size={14} color="#fff" />}
                </View>
              </TouchableOpacity></In>
            );
          })}
        </ScrollView>
        <In i={4}><Text style={styles.authHint}>{tr("You can't switch account types after your account is created.")}</Text></In>
      </View>
      <In i={4}>
      <TouchableOpacity
        style={[styles.ctaBtn, !selected && styles.ctaBtnDisabled]}
        onPress={selected ? proceed : null}
        activeOpacity={selected ? 0.8 : 1}
      >
        <Text style={[styles.ctaBtnText, !selected && styles.ctaBtnTextOff]}>{tr("Continue")}</Text>
      </TouchableOpacity>
      </In>
      <AgeGateModal
        visible={ageOpen}
        accountType={selected}
        onPass={() => { setAgeOpen(false); onNext(); }}
        onCancel={() => setAgeOpen(false)}
        onChildInstead={() => { setAgeOpen(false); onSelect("child"); }}
      />
    </View>
  );
}

// ─── Child join (name + family code, no email/password) ──────────────────────

function ChildJoinSlide({ onDone }) {
  const [name,    setName]    = useState("");
  const [code,    setCode]    = useState("");
  const keyboardUp = useKeyboardUp();
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState("");

  async function submit() {
    setError("");
    const n = name.trim();
    const c = normalizeFamilyCode(code);
    if (n.length < 1) { setError(tr("Enter your name.")); return; }
    if (c.length < 4) { setError(tr("Enter the family code from your parent.")); return; }
    setLoading(true);
    const res = await joinFamily(c, n);
    setLoading(false);
    if (!res.ok) {
      const map = {
        invalid_code: tr("That family code doesn't exist. Double-check it with your parent."),
        inactive:     tr("That family code isn't active anymore."),
        family_full:  tr("This family already has the maximum number of kids."),
        // Distinct from family_full on purpose: this one is fixable, and only
        // the parent can fix it. Saying "full" would send the kid to try again
        // forever.
        no_seats:     tr("Every seat in this family is taken. Ask your parent to add one in Drift, then try again."),
        no_plan:      tr("Your parent needs to choose a Drift Family plan first. Try again once they have."),
        no_consent:   tr("Your parent needs to finish setting up your family in Drift first. Ask them to open Drift, then try again."),
        bad_name:     tr("Enter your name."),
        network:      tr("Network error. Check your connection."),
        session:      tr("Couldn't finish signing in. Try again."),
      };
      setError(map[res.reason] || tr("Couldn't join the family. Try again."));
      return;
    }
    onDone(res.user);
  }

  return (
    <FormSlide keyboardUp={keyboardUp}>
      <View style={{ flex: 1 }}>
        {!keyboardUp && <In><View style={styles.stepBadge}><WaveIcon size={24} color={ACCENT} /></View></In>}
        <In i={1}><Text style={styles.question}>{tr("Join your{{p}}family", { p: keyboardUp ? " " : "\n" })}</Text></In>
        {!keyboardUp && (
          <In i={2}><Text style={styles.questionSub}>
            {tr("Type your name and the family code your parent gives you. No email needed.")}
          </Text></In>
        )}
        <In i={3} style={styles.authForm}>
          <Field
            label={tr("Your name")}
            placeholder={tr("Alex")}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="next"
            maxLength={40}
          />
          <Field
            label={tr("Family code")}
            style={{ letterSpacing: 4, textAlign: "center", fontSize: 20 }}
            placeholder="ABC123"
            value={code}
            onChangeText={(t) => setCode(normalizeFamilyCode(t))}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={submit}
            maxLength={12}
          />
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </In>
      </View>
      <In i={4}>
      <TouchableOpacity
        style={[styles.ctaBtn, loading && styles.ctaBtnBusy]}
        onPress={submit}
        disabled={loading}
      >
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.ctaBtnText}>{tr("Join family")}</Text>}
      </TouchableOpacity>
      </In>
    </FormSlide>
  );
}

// ─── Main Onboarding ──────────────────────────────────────────────────────────

export default function OnboardingScreen({ onComplete, signInOnly = false }) {
  // signInOnly: skip welcome + questionnaire, jump straight to auth slide
  const authStepIndex = STEPS.findIndex(s => s.id === "auth");
  const [stepIndex, setStepIndex] = useState(signInOnly ? authStepIndex : 0);
  const [answers, setAnswers] = useState({});
  // Chosen at the account_type step (personal | parent | child). Drives auth
  // rendering and whether the post-signup questionnaire runs. Returning sign-ins
  // skip selection and inherit their real type from the profile server-side.
  const [accountType, setAccountType] = useState("personal");
  // A returning device opens on the sign-in slide (signInOnly). If that user
  // chooses to CREATE a new account, we flip this so they run the real signup
  // flow — account-type picker included — instead of being stuck on sign-in.
  const [forceSignup, setForceSignup] = useState(false);
  const isNewSignup = !signInOnly || forceSignup;
  // The authenticated user is captured at the auth step, then carried through
  // the post-signup questionnaire until we finish and hand it to onComplete.
  const authedUserRef = useRef(null);
  const opened = useOpened(), arrived = useArrived();
  const reduce = useReducedMotion();
  // 0 = the sunrise cover, 1 = the paper the steps are on has risen over it.
  const paper = useSharedValue(signInOnly ? 1 : 0);
  const [sky, setSky] = useState(!signInOnly);
  const [leaving, setLeaving] = useState(0);
  const moving = useRef(null);
  const mounted = useRef(true);
  const [finishing, setFinishing] = useState(false);
  useEffect(() => () => { mounted.current = false; clearTimeout(moving.current); }, []);

  function goTo(next) {
    if (moving.current) return;
    const from = STEPS[stepIndex], to = STEPS[next];
    // The dial slide moves between its own three steps.
    if (from.id.startsWith("how") && to?.id.startsWith("how")) { setStepIndex(next); return; }
    setLeaving(next > stepIndex ? 1 : -1);
    const toCover = to?.id === "welcome", fromCover = from.id === "welcome";
    if (toCover) setSky(true);
    if (toCover || fromCover) paper.value = withTiming(toCover ? 0 : 1, { duration: reduce ? 0 : 720, easing: IN_OUT });
    moving.current = setTimeout(() => {
      moving.current = null;
      if (!to) { finishRef.current(); return; }
      setStepIndex(next);
      setLeaving(0);
      if (fromCover) setTimeout(() => setSky(false), 700);
    }, fromCover || toCover ? 400 : LEAVE_MS + 10);
  }

  function goToAccountType() {
    setForceSignup(true);
    goTo(STEPS.findIndex((s) => s.id === "account_type"));
  }

  const step = STEPS[stepIndex];

  // Back navigation. Auth (during signup) returns to the account-type picker so
  // a wrong pick is easy to undo; the picker itself returns to sign-in if the
  // user came from there, otherwise to the previous slide.
  //
  // "tasks" is deliberately excluded: it's the first post-signup step, and the
  // slide before it is auth — the account already exists by then, so going back
  // there would offer to sign up again.
  const canGoBack =
    step.id?.startsWith("how") ||
    step.id === "account_type" ||
    (step.id === "auth" && isNewSignup);

  function goBack() {
    if (!canGoBack) return;
    Keyboard.dismiss();
    if (step.id === "auth") {
      goTo(STEPS.findIndex((s) => s.id === "account_type"));
      return;
    }
    if (step.id === "account_type" && forceSignup) {
      setForceSignup(false);
      goTo(STEPS.findIndex((s) => s.id === "auth"));
      return;
    }
    goTo(Math.max(0, stepIndex - 1));
  }

  // Swipe right anywhere on the slide to go back — the same affordance as the
  // button, for people who never look at the top-left corner. Only claims the
  // gesture on a decisive mostly-horizontal drag so it can't steal scrolling
  // from the option lists or the keyboard-avoiding auth form.
  const backSwipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        g.dx > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 2.2,
      onPanResponderRelease: (_e, g) => {
        if (g.dx > 60) goBackRef.current?.();
      },
    })
  ).current;
  // The responder is created once, so point it at the latest goBack.
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  // TEMPORARY dev jumps. Pre-signup restarts at the welcome cover; post-signup
  // lands on the first questionnaire step, the same place a real signup arrives
  // at. Post-signup normally requires an authed user — when there isn't one,
  // finishing just completes with whatever answers were given, which is enough
  // to eyeball the slides.
  function devGoPreSignup() {
    setAnswers({});
    goTo(0);
  }
  function devGoPostSignup() {
    // Jumps past the auth step, so handleAuthDone never runs and
    // authedUserRef stays nil. If there is also no Supabase session on the
    // device, finish() then calls onComplete with no user and onboarding
    // cannot complete — which looks like the last slide hanging forever.
    // Say so up front instead of letting it look like a real bug.
    if (!authedUserRef.current) {
      supabase.auth.getSession().then(({ data }) => {
        if (!data?.session?.user?.id) {
          Alert.alert(
            tr("DEV skip — no session"),
            tr("This jumps past sign-in, so onboarding won't be able to finish. Sign in normally to test the full flow."),
          );
        }
      }).catch(() => {});
    }
    goTo(STEPS.findIndex((s) => s.id === "tasks"));
  }

  function canContinue() {
    if (!step.options) return true;
    return answers[step.id]?.length > 0;
  }

  function toggleAnswer(stepId, optId, type) {
    setAnswers((prev) => {
      const current = prev[stepId] || [];
      if (type === "single") return { ...prev, [stepId]: [optId] };
      if (current.includes(optId)) {
        return { ...prev, [stepId]: current.filter((x) => x !== optId) };
      }
      return { ...prev, [stepId]: [...current, optId] };
    });
  }

  async function finish() {
    setFinishing(true);
    try {
      await onComplete({ user: authedUserRef.current, answers: { ...answers, account_type: accountType } });
    } finally {
      // Still here only if the account couldn't be opened: bring the step back.
      if (!mounted.current) return;
      setFinishing(false);
      setLeaving(0);
    }
  }
  // Skipping clears the answers in the same tick, so finish from the latest render.
  const finishRef = useRef(finish);
  finishRef.current = finish;

  function goNext() {
    goTo(stepIndex + 1);
  }

  function handleAuthDone(user) {
    authedUserRef.current = user;
    // Pure sign-in (returning user, not creating a new account) — finish now.
    // Their real account type is resolved from the profile server-side.
    if (!isNewSignup) { onComplete({ user, answers: {} }); return; }
    // Parents and children are management/child accounts — they skip the
    // personal task/difficulty questionnaire entirely.
    if (accountType === "parent" || accountType === "child") {
      onComplete({ user, answers: { account_type: accountType } });
      return;
    }
    // Personal signups continue into the shortened post-signup questionnaire.
    goNext();
  }

  const onCover = step.id === "welcome";
  const sheet = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - paper.value) * height }],
    borderTopLeftRadius: interpolate(paper.value, [0, 0.8, 1], [44, 44, 0]),
    borderTopRightRadius: interpolate(paper.value, [0, 0.8, 1], [44, 44, 0]),
  }));
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -paper.value * height * 0.16 }] }));
  return (
    <View style={[styles.container, sky && { backgroundColor: "#24318F" }]}>
      {sky && <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, lift]}><WelcomeSky /></Reanimated.View>}
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.paper, sheet]}>
        <View style={styles.interiorAuroraA} />
        <View style={styles.interiorAuroraB} />
      </Reanimated.View>
      {opened && <StatusBar barStyle={onCover ? "light-content" : "dark-content"} />}

      {/* Back button — lets users undo a step (e.g. change account type). */}
      <View style={styles.backRow}>
        {canGoBack && (
          <TouchableOpacity onPress={goBack} accessibilityRole="button" accessibilityLabel={tr("Back")} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} style={styles.backBtn}>
            <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
              <SvgPath d="M15 5l-7 7 7 7" stroke={TEXT} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </TouchableOpacity>
        )}
        {!onCover && isNewSignup && arrived && <In style={styles.trackWrap}><SunPath at={stepIndex / (STEPS.length - 1)} /></In>}
      </View>

      <Leaves key={step.id.startsWith("how") ? "how" : step.id} leaving={leaving} style={{ flex: 1 }} {...(canGoBack ? backSwipe.panHandlers : {})}>
        {/* Nothing arrives until the opening is ready to show it. */}
        {arrived && <>
        {step.id === "welcome" && (
          <WelcomeSlide
            onNext={goNext}
            onDevPre={devGoPreSignup}
            onDevPost={devGoPostSignup}
          />
        )}
        {step.id?.startsWith("how") && (
          <HowItWorksSlide
            slideData={HOW_SLIDES.find(s => s.id === step.id)}
            stepNum={HOW_SLIDES.findIndex(s => s.id === step.id)}
            onNext={goNext}
          />
        )}
        {step.id === "account_type" && (
          <AccountTypeSlide
            selected={accountType}
            onSelect={setAccountType}
            onNext={goNext}
          />
        )}
        {step.id === "auth" && accountType === "child" && isNewSignup && (
          <ChildJoinSlide onDone={handleAuthDone} />
        )}
        {step.id === "auth" && !(accountType === "child" && isNewSignup) && (
          <AuthSlide
            onDone={handleAuthDone}
            defaultMode={isNewSignup ? "signup" : "login"}
            accountType={accountType}
            onNewAccount={goToAccountType}
          />
        )}
        {step.options && (
          <QuestionSlide
            step={step}
            answers={answers}
            onToggle={toggleAnswer}
            onNext={goNext}
            canContinue={canContinue()}
            // Task seeding is genuinely optional — you can add tasks any time.
            // Skipping clears the step so no tasks get seeded from a stale pick.
            onSkip={step.id === "tasks" ? () => {
              setAnswers(prev => ({ ...prev, tasks: [] }));
              goNext();
            } : null}
          />
        )}
        </>}
      </Leaves>
      {finishing && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}><In i={2}><Sun size={96} /></In></View>}
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BG,
    paddingTop: TOP_PAD,
  },
  backRow: { height: BACK_ROW, justifyContent: "center", paddingHorizontal: 12 },
  backBtn: { width: 40, height: 34, justifyContent: "center" },
  slide: {
    flex: 1,
    paddingHorizontal: 22,
    paddingBottom: Platform.OS === "ios" ? 72 : 52,
    overflow: "hidden",
  },

  // Interior aurora (all non-cover slides)
  interiorAuroraA: {
    position: "absolute",
    top: -120,
    right: -100,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: "rgba(36,80,240,0.05)",
  },
  interiorAuroraB: {
    position: "absolute",
    bottom: -100,
    left: -120,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: "rgba(46,194,126,0.05)",
  },

  // Welcome
  welcomeLogo: { fontFamily: FF.mark, fontSize: 20, color: "#FFFFFF", textAlign: "center" },
  welcomeHeadline: { fontFamily: FF.display, fontSize: 46, lineHeight: 50, letterSpacing: -1.4, color: "#FFFFFF", marginBottom: 12 },
  welcomeSub: { fontFamily: FF.body, fontSize: 17, lineHeight: 25, color: "rgba(255,255,255,0.88)", marginBottom: 26 },
  welcomeBtn: { height: 66, borderRadius: 33, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  welcomeBtnText: { fontFamily: FF.display, fontSize: 19, letterSpacing: -0.2, color: TEXT },

  // How-it-works
  howDial: { width: RING, height: RING, alignItems: "center", justifyContent: "center", marginBottom: 34 },
  howHeadline: { fontFamily: FF.display, fontSize: 30, color: TEXT, textAlign: "center", lineHeight: 37, letterSpacing: -0.3, marginBottom: 14 },
  howBody: { fontFamily: FF.body, fontSize: 16, color: MUTED, textAlign: "center", lineHeight: 24, marginBottom: 22, paddingHorizontal: 12 },
  howDetailText: { fontFamily: FF.bodyMed, fontSize: 14, color: "#1B3BC0", textAlign: "center", lineHeight: 20 },
  howKicker: {
    fontFamily: FF.kicker,
    fontSize: 11,
    color: ACCENT,
    letterSpacing: 3,
    marginBottom: 12,
  },
  howDetail: {
    backgroundColor: SAGE_LO,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 20,
    marginHorizontal: 8,
  },

  // Question
  stepBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: CARD_BG,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
    marginTop: 6,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: "#10204A",
    shadowOpacity: 0.07,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  question: {
    fontFamily: FF.display,
    fontSize: 33,
    color: TEXT,
    lineHeight: 39,
    letterSpacing: -0.2,
    marginBottom: 10,
  },
  questionSub: {
    fontFamily: FF.body,
    fontSize: 15,
    color: MUTED,
    marginBottom: 24,
    lineHeight: 22,
  },
  // Runs to the screen edges, so card shadows aren't cut off at the sides.
  optionsScroll: { flex: 1, marginHorizontal: -22 },
  optionCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: CARD_BG,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: BORDER,
    paddingVertical: 16,
    paddingHorizontal: 18,
    marginBottom: 10,
    shadowColor: "#10204A",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  optionCardSelected: {
    borderColor: ACCENT,
    backgroundColor: SAGE_LO,
    shadowOpacity: 0.09,
  },
  optionLabel: {
    fontFamily: FF.bodyMed,
    fontSize: 15,
    color: TEXT,
  },
  optionLabelSelected: { color: "#10204A" },
  optionSub: {
    fontFamily: FF.body,
    fontSize: 13,
    color: MUTED,
    marginTop: 3,
  },
  optionSubSelected: { color: "#1B3BC0" },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: "#C9D5F2",
    backgroundColor: CARD_BG,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 12,
  },
  checkSelected: {
    backgroundColor: ACCENT,
    borderColor: ACCENT,
  },

  // Auth
  verifyContent: {
    flex: 1,
    justifyContent: "center",
    paddingBottom: 24,
  },
  authForm: {
    marginTop: 8,
    padding: 18,
    borderRadius: 22,
    backgroundColor: CARD_BG,
    borderWidth: 1,
    borderColor: HAIRLINE,
    shadowColor: "#10204A",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  inputWrap: { marginBottom: 14 },
  inputLabel: {
    fontFamily: FF.bodyMed,
    fontSize: 13,
    color: MUTED,
    marginBottom: 7,
    letterSpacing: 0.2,
  },
  input: {
    backgroundColor: BG,
    borderWidth: 1.5,
    borderColor: "transparent",
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontFamily: FF.body,
    fontSize: 16,
    letterSpacing: 0, // iOS reuses text boxes; without this one keeps the code field's spacing
    color: TEXT,
  },
  inputFocused: {
    borderColor: ACCENT,
    backgroundColor: CARD_BG,
  },
  errorText: {
    color: "#D33A4B",
    fontFamily: FF.bodyMed,
    fontSize: 14,
    marginTop: 8,
    lineHeight: 20,
  },
  noticeText: {
    color: ACCENT,
    fontFamily: FF.bodyMed,
    fontSize: 14,
    marginTop: 8,
    lineHeight: 20,
  },
  authHint: {
    color: MUTED,
    fontFamily: FF.body,
    fontSize: 12,
    marginTop: 10,
    lineHeight: 17,
  },
  verifyNote: {
    color: MUTED,
    fontFamily: FF.body,
    fontSize: 14,
    lineHeight: 21,
  },
  switchMode: {
    fontFamily: FF.bodyMed,
    color: MUTED,
    fontSize: 14,
  },
  linkText: {
    fontFamily: FF.bodyMed,
    color: ACCENT,
    fontSize: 14,
  },

  // Buttons
  ctaBtn: {
    backgroundColor: "#2450F0",
    borderRadius: 30,
    paddingVertical: 19,
    alignItems: "center",
    marginTop: 16,
    shadowColor: "#10204A",
    shadowOpacity: 0.24,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  ctaBtnDisabled: { backgroundColor: "#DFE7F8", shadowOpacity: 0, elevation: 0 },
  ctaBtnTextOff: { color: MUTED },
  ctaBtnBusy: { opacity: 0.7 },
  // Deliberately quiet: an escape hatch, not a second call to action.
  skipBtn: { paddingVertical: 12, alignItems: "center" },
  skipText: { fontFamily: FF.body, fontSize: 13, color: FAINT },
  // TEMPORARY dev-tool row — see SHOW_DEV_TOOLS.
  devRow: { flexDirection: "row", justifyContent: "center", gap: 8, marginTop: 12 },
  secondaryBtn: {
    backgroundColor: CARD_BG,
    borderRadius: 30,
    borderWidth: 1,
    borderColor: BORDER,
    paddingVertical: 18,
    alignItems: "center",
    marginTop: 10,
  },
  secondaryBtnText: {
    color: ACCENT,
    fontFamily: FF.bodyMed,
    fontSize: 15,
  },
  ctaBtnText: {
    color: "#FFFFFF",
    fontFamily: FF.bodyMed,
    fontSize: 16,
    letterSpacing: 0.2,
  },
  legal: {
    fontFamily: FF.body,
    color: MUTED,
    fontSize: 12,
    textAlign: "center",
    marginTop: 14,
  },

  // Progress
  trackWrap: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", pointerEvents: "none" },
  track: { width: TRACK, height: 5, borderRadius: 3, backgroundColor: "#DCE6FA" },
  trackClip: { height: 5, borderRadius: 3, overflow: "hidden" },
  trackFill: { width: TRACK, height: 5, borderRadius: 3, backgroundColor: CLAY },
  trackSun: { position: "absolute", left: 0, top: -18.5 },
  paper: { backgroundColor: BG, overflow: "hidden" },
});
