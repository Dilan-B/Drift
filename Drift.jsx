import React, { useState, useEffect, useRef, useCallback, useContext, createContext } from "react";
import {
  View, Text, TouchableOpacity, TextInput, ScrollView,
  StyleSheet, KeyboardAvoidingView,
  StatusBar, Platform, Alert, AppState, Modal, PanResponder, Animated, 
  Linking, Dimensions, Pressable, useWindowDimensions,
} from "react-native";
import Constants from "expo-constants";
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import { getTheme } from "./theme";
import AICheckModal from "./AICheckModal";
import BlockedAppsModal from "./BlockedAppsModal";
import UsernameSetupModal from "./UsernameSetupModal";
import Swipeable from "./Swipeable";
import {
  fetchTasks, insertTask, updateTaskCredits, completeTaskRow, logWork, softDeleteTask,
  appendLedgerEntry, syncProfileStats, fetchProfileStats, flushPendingStats,
  clearPendingBalance, cache,
} from "./sync";
import { registerBackgroundRefresh } from "./backgroundRefresh";
import { requestNotificationPermission, notifyOutOfTime, notifyLowTime, resetTimeNotices, scheduleDailyReminder, cancelAllNotifications, registerForPushNotifications } from "./notifications";
import { applyBlocking, clearBlocking } from "./blockedApps";
import { retireOldFeatures } from "./retired";
import {
  recordSpend, getTodaySpentSeconds, flush as flushSpend, resetCache as resetSpendCache,
} from "./screenTimeStats";
import { Spinner } from "./Skeleton";
import { notify as notifyHaptic } from "./haptics";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useFonts } from "expo-font";
import {
  Onest_400Regular, Onest_600SemiBold, Onest_700Bold, Onest_800ExtraBold,
} from "@expo-google-fonts/onest";
import { Unbounded_700Bold, Unbounded_800ExtraBold } from "@expo-google-fonts/unbounded";
import { FF, FIRE } from "./theme";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Path, Circle as SvgCircle } from "react-native-svg";
import {
  CheckIcon,
  ClockIcon,
  CloseIcon,
} from "./Icons";
import {
  requestScreenTimeAuth, getScreenTimeAuthStatus, isNativeBlockingAvailable,
  openNativeAppPicker,
} from "./blockedApps";
import {
  startBalanceMonitoring, stopBalanceMonitoring, consumeDepletedFlag, consumeUsedSeconds,
  getDiagnostics, updateSharedBalance, startDriftInLiveActivity, 
  endDriftInLiveActivity, setProStatus, setAppearance,
} from "./screenTime";
import { supabase, syncScreenTime, safeGetSession, saveOnboardingResponses, getAppConfig, isVersionOutdated, fetchAppStoreLatest, markSignOutRequested } from "./supabase";
import ForceUpdateModal from "./ForceUpdateModal";
import { handleSupabaseAuthCallback } from "./authLinks";
import OnboardingScreen from "./OnboardingScreen";
import LengthSlider from "./LengthSlider";
import ProfileScreen from "./ProfileScreen";
import FriendsScreen, { PostSheet } from "./Feed";
import { clearPostCache, requestFriend } from "./posts";
import PaywallScreen from "./PaywallScreen";
import RedeemCodeModal from "./RedeemCodeModal";
import { useSubscription } from "./useSubscription";
import ReviewPromptScreen from "./ReviewPromptScreen";
import { claimReviewPrompt, readyForReview } from "./reviewPrompt";
import TutorialOverlay from "./TutorialOverlay";
import { markWhatsNewSeen, whatsNewDue } from "./whatsNew";
import Sky from "./Sky";
import steady from "./steady";
import { GREEN, PAPER, drawVeil, useHoldOpening, useIntroDone, useOpened } from "./Opening";
import { Door, Hills } from "./Land";
import { Ground, useArrival } from "./Arrival";
import { clearRecordings, getRecording } from "./recordings";
import { Burst, Press, RollingTime, rise } from "./Motion";
import Reanimated, {
  FadeOutLeft, LinearTransition, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming,
} from "react-native-reanimated";
import { useDailyLoop } from "./useDailyLoop";
import { usePact } from "./usePact";
import { PactOverSheet, PactRow, PactSheet, confirmLeave, pactProblem } from "./Pact";
import { PlanCard, StartTaskSheet, RewardSheet, SavedWorkRow, TaskSessionScreen } from "./TaskSession";
import Tip, { useTip } from "./Tip";
import {
  PLAN_GRANT_MINUTES, PLAN_LEDGER_REASON, PLAN_MIN_TASKS, REWARDS, balanceAfterPlan, planGrantedOnServer, repeatableTasks,
} from "./dayPlan";
import ParentShell from "./ParentShell";
import { identify, track, trackScreen, startAnalytics, disableAnalytics } from "./analytics";
import { getAppleRevocationCode } from "./appleSignIn";
import ChildShell from "./ChildShell";
import { cached, rateLimited } from "./apiGuards";
import {
  TouchTracker, Pop, 
} from "./Anim";

import { tr } from "./i18n";
// ── Theme context ─────────────────────────────────────────────
export const ThemeContext = createContext({ dark: false, theme: getTheme(false) });
const useTheme = () => useContext(ThemeContext);

// ── Design tokens (light defaults — components use useTheme()) ─
const ink = {
  void: "#070B1F", deep: "#1A2B1F", mid: "#6B8A78",
  faint: "#A9B6DC", ghost: "rgba(14,27,61,0.07)", border: "rgba(14,27,61,0.09)",
};
const paper = { warm: "#F4F9F6", card: "#FFFFFF" };

/**
 * Shown while fonts load, while the app hydrates, and — the one that matters —
 * while entitlement is still undecided: the paywall gate must be able to show
 * something that isn't the app. It's the opening's own green, and keeps the
 * opening (Opening.jsx) in front until there is something to reveal.
 */
function BootSplash() {
  useHoldOpening();
  const opened = useOpened();
  return <View style={{ flex: 1, backgroundColor: opened ? PAPER : GREEN }} />;
}
// Legacy aliases, remapped onto the organic-editorial system (theme.js FF).
// Older corners of this file still reference these names; pointing them at the
// current typefaces migrates every remaining usage without touching each line.
const FO  = FF.bodyBold;  // stat values, popup numbers
const FK  = FF.bodyMed;   // subheadings, row titles
const FB  = FF.body;      // body text joins the brand sans instead of system default

// ── Helpers ──────────────────────────────────────────────────
const fmtMins = m => m <= 0 ? "0m" : m < 60 ? `${m}m` : m % 60 > 0 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 60)}h`;
// Use LOCAL date, not UTC. Using ISO/UTC caused tasks to disappear mid-day
// for users in non-UTC timezones (the "day" would flip while they were still
// awake, triggering the reset branch on next launch).
const dayKeyOfDate = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
const todayKey    = () => dayKeyOfDate(new Date());

const makeUuid = () => {
  if (typeof Crypto.randomUUID === "function") return Crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = Math.floor(Math.random() * 16);
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};
const pad2         = n => String(n).padStart(2, "0");
const timeToMins   = t => {
  const raw = String(t || "").trim();
  const m12 = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m?\.?$/i);
  if (m12) {
    let h = Number(m12[1]);
    const min = Number(m12[2] || 0);
    if (h < 1 || h > 12 || min < 0 || min > 59) return null;
    const pm = m12[3].toLowerCase() === "p";
    if (h === 12) h = 0;
    return (pm ? h + 12 : h) * 60 + min;
  }
  const m24 = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!m24) return null;
  const h = Number(m24[1]), min = Number(m24[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
};
const minsToTime   = mins => {
  const n = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(n / 60);
  const min = n % 60;
  return `${h % 12 || 12}:${pad2(min)} ${h >= 12 ? "PM" : "AM"}`;
};
const prettyTime   = t => {
  const mins = timeToMins(t);
  if (mins == null) return t || "";
  return minsToTime(mins);
};
const minsToDate = mins => {
  const n = ((mins % 1440) + 1440) % 1440;
  const d = new Date();
  d.setHours(Math.floor(n / 60), n % 60, 0, 0);
  return d;
};
const dateToMins = d => d.getHours() * 60 + d.getMinutes();

function TimePickerButton({ value, onChange, fallback = "9:00 AM", dark = false, theme, style, textStyle }) {
  const th = theme || getTheme(dark);
  const { ink, paper, earn } = th;
  const currentMins = timeToMins(value) ?? timeToMins(fallback) ?? 540;
  const [iosOpen, setIosOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(() => minsToDate(currentMins));

  const openPicker = () => {
    const pickerDate = minsToDate(currentMins);
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: pickerDate,
        mode: "time",
        is24Hour: false,
        onChange: (event, selectedDate) => {
          if (event.type === "set" && selectedDate) onChange?.(minsToTime(dateToMins(selectedDate)));
        },
      });
      return;
    }
    setDraftDate(pickerDate);
    setIosOpen(true);
  };

  const confirmIos = () => {
    onChange?.(minsToTime(dateToMins(draftDate)));
    setIosOpen(false);
  };

  return (
    <>
      <TouchableOpacity
        onPress={openPicker}
        activeOpacity={0.85}
        style={[{
          minWidth: 104,
          paddingVertical: 8,
          paddingHorizontal: 10,
          borderRadius: 10,
          backgroundColor: paper.warm,
          borderWidth: 1,
          borderColor: ink.border,
          alignItems: "center",
          justifyContent: "center",
        }, style]}
      >
        <Text style={[{
          color: ink.deep,
          fontFamily: FO,
          fontSize: 12,
          textAlign: "center",
        }, textStyle]}>
          {prettyTime(value || fallback)}
        </Text>
      </TouchableOpacity>
      {Platform.OS === "ios" && (
        <Modal visible={iosOpen} transparent animationType="fade" onRequestClose={() => setIosOpen(false)}>
          <Pressable
            onPress={() => setIosOpen(false)}
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.42)", justifyContent: "flex-end" }}
          >
            <Pressable
              onPress={(e) => e.stopPropagation?.()}
              style={{
                backgroundColor: paper.card,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                paddingTop: 16,
                paddingHorizontal: 18,
                paddingBottom: 32,
                borderWidth: 1,
                borderColor: ink.border,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <TouchableOpacity onPress={() => setIosOpen(false)} style={{ paddingVertical: 10, paddingHorizontal: 4 }}>
                  <Text style={{ fontFamily: FB, fontSize: 15, color: ink.mid }}>{tr("Cancel")}</Text>
                </TouchableOpacity>
                <Text style={{ fontFamily: FK, fontSize: 18, color: ink.deep }}>{tr("Choose time")}</Text>
                <TouchableOpacity onPress={confirmIos} style={{ paddingVertical: 10, paddingHorizontal: 4 }}>
                  <Text style={{ fontFamily: FK, fontSize: 15, color: earn.sage }}>{tr("Done")}</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={draftDate}
                mode="time"
                display="spinner"
                is24Hour={false}
                textColor={ink.deep}
                themeVariant={dark ? "dark" : "light"}
                onChange={(_, selectedDate) => {
                  if (selectedDate) setDraftDate(selectedDate);
                }}
                style={{ alignSelf: "stretch" }}
              />
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </>
  );
}
const isBlockedHourNow = (rules) => {
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  return (rules || []).some(r => {
    if (!r?.enabled) return false;
    const start = timeToMins(r.start);
    const end = timeToMins(r.end);
    if (start == null || end == null || start === end) return false;
    return start < end ? cur >= start && cur < end : cur >= start || cur < end;
  });
};
const fmtSecLeft  = s => {
  // Negative balance is intentionally never shown — there is no "debt" model.
  if (s < 0) s = 0;
  if (s === 0)  return "locked";
  if (s < 60)   return `0:${String(s).padStart(2, "0")}`;
  if (s < 3600) return `${Math.floor(s/60)}:${String(s%60).padStart(2, "0")}`;
  const h = Math.floor(s/3600), m = Math.floor((s%3600)/60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
};
const mergeCompletedTasks = (...groups) => {
  const seen = new Set();
  return groups
    .flat()
    .filter(t => t?.done)
    .filter(t => {
      const key = String(t.id || `${t.title}-${t.completedAt || ""}`);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

// ── Storage (in-memory) ──────────────────────────────────────
const isTodayTask = (task, day = todayKey()) => {
  const taskDay = task?.task_date || task?.createdAt?.slice?.(0, 10);
  return taskDay ? taskDay === day : true;
};
const mergeTaskRecords = (...groups) => {
  const byId = new Map();
  groups.flat().filter(Boolean).forEach(task => {
    const key = String(task.id || `${task.title}-${task.createdAt || task.task_date || ""}`);
    byId.set(key, { ...(byId.get(key) || {}), ...task });
  });
  return [...byId.values()];
};
const cacheFullTasks = async (uid, nextVisibleTasks, knownTasks = []) => {
  if (!uid) return;
  const existing = knownTasks.length ? knownTasks : await cache.loadTasks(uid).catch(() => []);
  return cache.saveTasks(uid, mergeTaskRecords(existing, nextVisibleTasks));
};

// Fields a server fetch (rowToTask) may return undefined, which must not clobber
// a value the local cache still holds. `scheduledTime` has no column at all.
// `recurringTemplateId` gained one in schema_v5 and now comes back from the
// server — but rows created before that migration have it NULL, so the cache
// still backfills those. Once no pre-v5 rows remain in any live task window,
// recurringTemplateId can drop off this list.
const CLIENT_ONLY_TASK_FIELDS = ["recurringTemplateId", "scheduledTime"];
const rehydrateClientFields = (remoteTasks, cachedTasks) => {
  const cachedById = new Map((cachedTasks || []).map(t => [t.id, t]));
  return (remoteTasks || []).map(t => {
    const c = cachedById.get(t.id);
    if (!c) return t;
    const merged = { ...t };
    for (const f of CLIENT_ONLY_TASK_FIELDS) {
      if (merged[f] == null && c[f] != null) merged[f] = c[f];
    }
    return merged;
  });
};

// Collapse accidental duplicate instances of the same task on the same day.
// An older dedup bug let a recurring template materialize several times (the
// template link was stripped by the server round-trip, so the guard missed
// it), leaving the user with the same task repeated in one day's list. Keep the
// earliest pending instance per signature; return the extra ids so callers can
// tombstone them. Completed tasks are never collapsed — they're history.
// Content identity for a task on a given day. Deliberately excludes the
// template link: that field is client-only (the server has no column for it),
// so it survives a round-trip only if the local cache still holds the row.
// Anything that must be reliable across a cold boot keys off this instead.
const taskSignature = (t, day) =>
  `${t.title}|${t.cat}|${t.minutes}|${day ?? (t.task_date || "")}`;

const collapseDuplicateTasks = (list) => {
  const seen = new Set();
  const kept = [];
  const removedIds = [];
  for (const t of (list || [])) {
    if (t.done) { kept.push(t); continue; }
    // Two identical pending tasks on the same day collapse to one.
    const sig = taskSignature(t);
    if (seen.has(sig)) { removedIds.push(t.id); continue; }
    seen.add(sig);
    kept.push(t);
  }
  return { kept, removedIds };
};

// ── Deleted-task tombstone ───────────────────────────────────
// The task cache (cacheFullTasks) is append-only and the boot loader merges any
// cached task missing from the server back into the visible list. After a
// soft-delete the row is gone from the server but can linger in the cache, so it
// reappears on reopen. A persisted set of deleted ids, filtered at boot,
// guarantees a deleted task stays gone regardless of cache/server lag.
const deletedIdsKey = (uid) => `drift_deleted_ids_${uid}`;
const loadDeletedIds = async (uid) => {
  if (!uid) return new Set();
  try { return new Set(JSON.parse((await AsyncStorage.getItem(deletedIdsKey(uid))) || "[]")); }
  catch { return new Set(); }
};
const addDeletedId = async (uid, id) => {
  if (!uid || !id) return;
  try {
    const ids = await loadDeletedIds(uid);
    ids.add(id);
    await AsyncStorage.setItem(deletedIdsKey(uid), JSON.stringify([...ids].slice(-500)));
  } catch {}
};
const removeDeletedId = async (uid, id) => {
  if (!uid || !id) return;
  try {
    const ids = await loadDeletedIds(uid);
    if (ids.delete(id)) await AsyncStorage.setItem(deletedIdsKey(uid), JSON.stringify([...ids]));
  } catch {}
};

const storage = {
  get: async (key) => ({ value: await AsyncStorage.getItem(key) }),
  set: async (key, value) => { await AsyncStorage.setItem(key, value); },
};

const BLOCKED_TASK_RE = /\b(goon|gooning|fap|fapping|jerk\s*off|jack\s*off|wank|masturbat|porn|hentai|onlyfans|xvideo|xhamster|nhentai|rule\s*34|edg(e|ing)\b(?!.*code)|69|blow\s*job|hand\s*job|sex(?!t)|nud[ei]|xxx|orgasm|boner|erection|cum\b|suck\s*(my|a|it)|eat\s*ass|anal\b|dildo|vibrator|fleshlight)\b/i;
const VAGUE_TASK_RE = /^(stuff|things?|work|task|do it|idk|whatever|something|nothing|asdf|aaa+|test|hi|hey|lol|bruh|hmm+|ok|yes|no|nah|yep|pls|help|bro|dude|chill|vibe|vibes|blah|meh|ugh|haha|lmao|yolo|swag|based|slay|cap|bet|fr|ngl|tbh|ong|fam|sus|ratio|w|l|x+|z+|\.+|!+|\?+|a{2,}|ha+)$/i;
const MIN_TASK_TITLE_LEN = 4;
const MIN_TASK_TITLE_WORDS = 2;
// ── Add Task Overlay ─────────────────────────────────────────
// Must be multiples of the slider's 15m step so tapping one lands exactly on
// a slider position rather than a value the thumb can't represent.
const QUICK_LENGTHS = [15, 30, 60, 120];

function AddTaskOverlay({ onSave, onClose }) {
  const { dark, theme } = useTheme();
  const { ink, paper, earn } = theme;

  const [title,    setTitle]    = useState("");
  const [mins,     setMins]     = useState(30);
  const [evaluating, setEvaluating] = useState(false);
  const [evalError,  setEvalError]  = useState("");
  const [saved,      setSaved]      = useState(false);
  const entrance = useRef(new Animated.Value(0)).current;
  const titleRef = useRef(null);

  useEffect(() => {
    Animated.spring(entrance, {
      toValue: 1,
      useNativeDriver: true,
      damping: 24,
      stiffness: 180,
      overshootClamping: true,
      mass: 0.8,
    }).start();
    // Not autoFocus: iOS blocks the UI while it loads its first keyboard, so
    // the screen has to be standing still by then.
    const id = setTimeout(() => titleRef.current?.focus(), 380);
    return () => clearTimeout(id);
  }, [entrance]);

  const closeWithAnimation = useCallback((success = false) => {
    if (success) setSaved(true);
    const delay = success ? 360 : 0;
    setTimeout(() => {
      Animated.timing(entrance, {
        toValue: 0,
        duration: success ? 260 : 210,
        useNativeDriver: true,
      }).start(() => onClose?.());
    }, delay);
  }, [entrance, onClose]);

  // Swipe right to dismiss
  const slideX   = useRef(new Animated.Value(0)).current;
  const swipeRef = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gs) =>
        gs.dx > 0 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.8 && gs.dx > 12,
      onPanResponderMove: (_, gs) => {
        if (gs.dx > 0) slideX.setValue(gs.dx);
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dx > 100) {
          Animated.timing(slideX, { toValue: 400, duration: 180, useNativeDriver: true }).start(() => closeWithAnimation(false));
        } else {
          Animated.spring(slideX, { toValue: 0, useNativeDriver: true, overshootClamping: true }).start();
        }
      },
    })
  ).current;

  // Duration auto-guess from the title.
  useEffect(() => {
    if (title.length < 4) return;
    const lo = title.toLowerCase();
    const minM = title.match(/(\d+)\s*(?:min|m\b)/i);
    const hrM  = title.match(/(\d+)\s*(?:hr|h\b)/i);
    if (minM) setMins(parseInt(minM[1]));
    else if (hrM) setMins(parseInt(hrM[1]) * 60);
    else if (/make.*bed|brush.*teeth|floss|take.*vitamin|drink.*water|unload.*dishwasher|take.*trash|wipe.*counter/i.test(lo)) setMins(2);
    else if (/stretch|meditate|journal|tidy|pick.*up|fold.*laundry|shower|get.*dressed|pack.*lunch|empty.*trash/i.test(lo)) setMins(5);
    else if (/clean|dishes|vacuum|laundry|walk.*dog|cook|meal.*prep/i.test(lo)) setMins(15);
    else if (/read|study|practice|homework|review/i.test(lo)) setMins(20);
    else if (/gym|run|workout|swim|yoga|hike|work|meeting|code/i.test(lo)) setMins(30);
    else if (/no.*phone|deep.*clean|meal.*plan/i.test(lo)) setMins(60);
  }, [title]);

  const save = async () => {
    if (!title.trim() || evaluating) return;
    const trimmed = title.trim();
    if (BLOCKED_TASK_RE.test(trimmed)) {
      setEvalError(tr("That task isn't allowed. Try something productive!"));
      return;
    }
    if (trimmed.length < MIN_TASK_TITLE_LEN || trimmed.split(/\s+/).length < MIN_TASK_TITLE_WORDS || VAGUE_TASK_RE.test(trimmed)) {
      setEvalError(tr("Be specific! Describe what you'll actually do (e.g. \"Read 20 pages\" not \"stuff\")."));
      return;
    }
    setEvaluating(true);
    setEvalError("");

    // A task is worth nothing until it's proven; the reward is chosen then
    // (dayPlanRules.js), so there is no value to estimate here.
    const task = {
      id: makeUuid(),
      title:   title.trim(),
      cat: "life",
      minutes: mins,
      done:    false,
      credits: 0,
      xp:      0,
      aiCheck:  true,
      aiValued: false,
      aiPending: false,
      aiReasoning: "",
      task_date: todayKey(),
      // Anchor for the AI Check unlock countdown. The server re-reads
      // tasks.created_at and is the authority; this is only so the countdown
      // is honest in the seconds before the insert round-trips.
      createdAt: new Date().toISOString(),
    };
    onSave(task);
    closeWithAnimation(true);
  };

  const safeTop = Platform.OS === "ios" ? 62 : (StatusBar.currentHeight || 24) + 12;
  const enterY = entrance.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  const enterScale = entrance.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] });
  const ready = !!title.trim();
  const durLabel = mins >= 60 ? `${Math.floor(mins/60)}h ${mins%60 ? `${mins%60}m` : ""}`.trim() : `${mins}m`;

  return (
    <Animated.View style={{
      flex: 1,
      opacity: entrance,
      transform: [{ translateX: slideX }, { translateY: enterY }, { scale: enterScale }],
    }}
      {...swipeRef.panHandlers}>
      <View style={{ flex: 1, backgroundColor: paper.warm }}>
        {/* Saved confirmation — floats over everything during the close beat */}
        {saved && (
          <View pointerEvents="none" style={{
            position: "absolute", top: safeTop, left: 22, right: 22, zIndex: 10,
            padding: 14, borderRadius: 16,
            backgroundColor: earn.terraLo,
            borderWidth: 1, borderColor: ink.border,
            alignItems: "center",
          }}>
            <Text style={{ fontFamily: FF.bodyMed, fontSize: 14, color: earn.sage }}>
              {tr("Task added")}
            </Text>
          </View>
        )}

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingTop: safeTop, paddingHorizontal: 20 }}>
            <Press onPress={() => closeWithAnimation(false)} accessibilityLabel={tr("Close")} hitSlop={10}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: paper.sand }}>
              <CloseIcon size={18} color={ink.deep} strokeWidth={2.4} />
            </Press>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <TextInput
              ref={titleRef} value={title} onChangeText={setTitle} multiline submitBehavior="blurAndSubmit"
              accessibilityLabel={tr("What needs doing?")}
              placeholder={tr("What needs doing?")}
              placeholderTextColor={ink.faint}
              maxLength={80}
              returnKeyType="go"
              onSubmitEditing={() => { if (ready && !evaluating) save(); }}
              selectionColor={FIRE.main}
              style={{ fontFamily: FF.display, fontSize: 36, lineHeight: 42, letterSpacing: -1, color: ink.deep, minHeight: 92, paddingTop: 8, paddingBottom: 6, textAlignVertical: "top" }}
            />
            {!!evalError && (
              <Reanimated.View entering={rise(0)} style={{ padding: 14, borderRadius: 20, marginBottom: 14, backgroundColor: theme.danger.bg }}>
                <Text style={{ fontFamily: FF.body, fontSize: 14, lineHeight: 20, color: theme.danger.fg }}>{evalError}</Text>
              </Reanimated.View>
            )}

            <Reanimated.View entering={rise(1)} style={{ backgroundColor: paper.card, borderRadius: 34, padding: 20, marginTop: 6 }}>
              <Text style={{ fontFamily: FF.num, fontSize: 44, lineHeight: 56, letterSpacing: -1.5, color: ink.deep }}>{durLabel}</Text>
              <LengthSlider
                minimumValue={15}
                maximumValue={300}
                step={15}
                value={mins}
                onValueChange={setMins}
                accent={earn.sage}
                track={paper.sand}
                soil={ink.border}
                textColor={ink.mid}
                leftLabel="15m"
                rightLabel="5h"
              />

              {/* Quick lengths — dragging a slider to an exact common value is
                  fiddly; these snap straight to it. */}
              <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
                {QUICK_LENGTHS.map(m => {
                  const active = mins === m;
                  return (
                    <Press
                      key={m}
                      onPress={() => setMins(m)}
                      accessibilityState={{ selected: active }}
                      style={{ flex: 1, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: active ? earn.deep : paper.sand }}
                    >
                      <Text style={{ fontFamily: FF.bodyBold, fontSize: 15, color: active ? (dark ? "#0A1230" : "#FFFFFF") : ink.deep }}>
                        {m >= 60 ? `${m / 60}h` : `${m}m`}
                      </Text>
                    </Press>
                  );
                })}
              </View>

            </Reanimated.View>

          </ScrollView>

          <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: Platform.OS === "ios" ? 34 : 16 }}>
            <Press onPress={save} disabled={!ready || evaluating} haptic="Medium" style={{
              height: 62, borderRadius: 31, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 9,
              backgroundColor: ready ? earn.deep : paper.sand, opacity: evaluating ? 0.7 : 1,
            }}>
              {evaluating && <Spinner size={18} color={dark ? "#0A1230" : "#FFFFFF"} />}
              <Text style={{ fontFamily: FF.display, fontSize: 18, color: ready ? (dark ? "#0A1230" : "#FFFFFF") : ink.mid }}>
                {evaluating ? tr("Adding…") : ready ? tr("Add task") : tr("Name your task first")}
              </Text>
            </Press>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Animated.View>
  );
}

// ── Dev / test accounts ──────────────────────────────────────
// Signing out of one of these deletes the account (see signOut), so the
// address can be reused for a fresh sign-up as many times as needed. Gmail
// "+tag" variants count too (driftappcontact+2@gmail.com), which allows several
// test accounts to exist at the same time.
const DEV_RESET_EMAILS = ["driftappcontact@gmail.com"];
const isDevResetEmail = (email) => {
  const e = String(email || "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return false;
  return DEV_RESET_EMAILS.includes(`${e.slice(0, at).split("+")[0]}@${e.slice(at + 1)}`);
};

// ── Today View ───────────────────────────────────────────────
function StatPill({ label, value, dark }) {
  const { ink } = getTheme(dark);
  return (
    <View style={{
      flexDirection: "row", alignItems: "center", gap: 5, height: 36, borderRadius: 18, paddingHorizontal: 13,
      backgroundColor: dark ? "rgba(18,26,58,0.72)" : "rgba(255,255,255,0.72)",
    }}>
      <Text style={{ fontFamily: FF.bodyBold, fontSize: 14, color: ink.deep }}>{value}</Text>
      <Text style={{ fontFamily: FF.body, fontSize: 13, color: ink.mid }}>{label}</Text>
    </View>
  );
}

const TaskRow = steady(function TaskRow({ task: t, index, ready, onOpen, onDelete, onSwipeLockChange, dark }) {
  const { ink, paper, earn } = getTheme(dark);
  const askDelete = () => Alert.alert(tr("Delete {{title}} task?", { title: t.title }), tr("\"{{title}}\" will be removed from today.", { title: t.title }), [
    { text: tr("Cancel"), style: "cancel" },
    { text: tr("Delete"), style: "destructive", onPress: () => onDelete?.(t.id) },
  ]);
  return (
    <Reanimated.View entering={rise(index + 2)} exiting={FadeOutLeft.duration(220)} layout={LinearTransition.duration(240)} style={{ marginBottom: 12 }}>
      <Swipeable
        onDelete={() => onDelete?.(t.id)}
        confirmTitle={tr("Delete {{title}} task?", { title: t.title })}
        confirmMessage={tr("\"{{title}}\" will be removed.", { title: t.title })}
        onActiveChange={onSwipeLockChange}
      >
        <Press
          onPress={() => onOpen(t)} onLongPress={askDelete} to={0.97}
          accessibilityActions={[{ name: "delete", label: tr("Delete") }]}
          onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "delete") askDelete(); }}
          style={{ flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: paper.card, borderRadius: 26, padding: 14, paddingLeft: 20 }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FF.bodyBold, fontSize: 16.5, lineHeight: 21, color: ink.deep }} numberOfLines={2}>{t.title}</Text>
            <Text style={{ fontFamily: FF.body, fontSize: 13.5, color: ink.mid, marginTop: 3 }}>{fmtMins(t.minutes)}</Text>
          </View>
          <View style={{ height: 42, paddingHorizontal: 17, borderRadius: 21, justifyContent: "center", backgroundColor: ready ? earn.deep : FIRE.main }}>
            <Text style={{ fontFamily: FF.bodyBold, fontSize: 14.5, color: ready ? (dark ? "#0A1230" : "#FFFFFF") : FIRE.onFire }}>
              {ready ? tr("Prove it") : tr("Start")}
            </Text>
          </View>
        </Press>
      </Swipeable>
    </Reanimated.View>
  );
});

// The balance sits straight on the sky (Sky.jsx, behind the whole app). The task
// list is a sheet over it, and the sun sets behind that sheet's edge.
const TodayView = steady(function TodayView({ tasks, credits, onOpenTask, plan, proofs, bankMinutes = 0, pact, held, onOpenPact, onOpenReward, onDelete, onAdd, scrollRef, onSwipeLockChange, dark, secLeft, burst, arrival, outside }) {
  const { ink, paper, earn } = getTheme(dark);
  const { height: H } = useWindowDimensions();
  const onDeep = dark ? "#0A1230" : "#FFFFFF";
  const pending = tasks.filter(t => !t.done);
  const done = tasks.filter(t => t.done);
  const unlocked = secLeft > 0;
  const mood = plan ? "locked" : unlocked && !held ? "open" : "empty", hills = plan ? 104 : 132;

  return (
    <ScrollView ref={scrollRef} style={{ flex: 1, overflow: outside ? "visible" : "hidden" }} contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
      <View style={{ paddingHorizontal: 24, minHeight: H * 0.33, justifyContent: "flex-end", paddingBottom: plan ? 46 : 74 }}>
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: -44 }}>
          <Hills dark={dark} mood={mood} height={hills} />
          {outside && <Ground dark={dark} mood={mood} hills={hills} />}
        </View>
        <Reanimated.View style={arrival.hero}>
        {plan ? (
          <PlanCard {...plan} onAdd={onAdd} taskCount={tasks.length} dark={dark} />
        ) : (
          <Reanimated.View entering={rise(0)}>
            <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: ink.deep }}>
              {held ? tr("Apps locked") : unlocked ? tr("Available now") : tr("No time earned yet")}
            </Text>
            <View style={{ marginVertical: 2, marginLeft: -5 }}>
              <RollingTime seconds={Math.max(0, secLeft)} size={66} color={ink.deep} tight />
              <View pointerEvents="none" style={{ position: "absolute", left: 130, top: 44 }}><Burst fire={burst} /></View>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              <StatPill dark={dark} value={fmtMins(credits.earned || 0)} label={tr("earned")} />
              <StatPill dark={dark} value={fmtMins(credits.spent || 0)} label={tr("used")} />
            </View>
          </Reanimated.View>
        )}
        </Reanimated.View>
      </View>

      <Reanimated.View style={[{ flexGrow: 1, backgroundColor: paper.warm, borderTopLeftRadius: 38, borderTopRightRadius: 38, paddingHorizontal: 18, paddingTop: 24, paddingBottom: 140 }, arrival.sheet]}>
        {/* Carries the sheet on behind the tab bar while the land is still there. */}
        {outside && <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: "100%", height: H * 0.5, backgroundColor: paper.warm }} />}
        {!!pact && <PactRow pact={pact} onPress={onOpenPact} dark={dark} />}
        <SavedWorkRow bankMinutes={bankMinutes} onPress={onOpenReward} dark={dark} />

        <Reanimated.View entering={rise(1)} layout={LinearTransition.duration(240)} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 18, paddingLeft: 6 }}>
          <Text style={{ fontFamily: FF.display, fontSize: 28, letterSpacing: -0.8, color: ink.deep }}>{tr("Today")}</Text>
          <Press onPress={onAdd} haptic="Medium" style={{ flexDirection: "row", alignItems: "center", gap: 7, height: 46, paddingHorizontal: 18, borderRadius: 23, backgroundColor: earn.deep }}>
            <PlusGlyph color={onDeep} />
            <Text style={{ fontFamily: FF.bodyBold, fontSize: 15, color: onDeep }}>{tr("Add task")}</Text>
          </Press>
        </Reanimated.View>

        {tasks.length === 0 && (
          <Reanimated.View entering={rise(2)} style={{ alignItems: "center", paddingTop: 26 }}>
            <Door width={78} />
            <Text style={{ fontFamily: FF.display, fontSize: 22, color: ink.deep, marginTop: 16, letterSpacing: -0.4 }}>{tr("No tasks")}</Text>
            <Text style={{ fontFamily: FF.body, fontSize: 15, color: ink.mid, marginTop: 4 }}>{tr("Add one to begin.")}</Text>
          </Reanimated.View>
        )}

        {pending.map((t, i) => (
          <TaskRow key={t.id} task={t} index={i} ready={!!proofs?.[t.id]} onOpen={onOpenTask} onDelete={onDelete} onSwipeLockChange={onSwipeLockChange} dark={dark} />
        ))}

        {done.length > 0 && (
          <Reanimated.View layout={LinearTransition.duration(240)} style={{ marginTop: pending.length ? 16 : 0, paddingHorizontal: 6 }}>
            <Text style={{ fontFamily: FF.bodyBold, fontSize: 15, color: ink.mid, marginBottom: 8 }}>{tr("Done")}</Text>
            {done.map((t, i) => (
              <Reanimated.View key={t.id} entering={rise(i)} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 9 }}>
                <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: earn.green, alignItems: "center", justifyContent: "center" }}>
                  <CheckIcon size={15} color={dark ? "#0A1230" : "#FFFFFF"} strokeWidth={2.8} />
                </View>
                <Text style={{ flex: 1, fontFamily: FF.bodyMed, fontSize: 15.5, color: ink.mid }} numberOfLines={1}>{t.title}</Text>
                {t.credits > 0 && <Text style={{ fontFamily: FF.bodyBold, fontSize: 14, color: earn.green }}>+{fmtMins(t.credits)}</Text>}
              </Reanimated.View>
            ))}
          </Reanimated.View>
        )}
      </Reanimated.View>
    </ScrollView>
  );
});

function PlusGlyph({ color }) {
  return <Svg width={15} height={15} viewBox="0 0 16 16"><Path d="M8 2v12M2 8h12" stroke={color} strokeWidth={2.6} strokeLinecap="round" /></Svg>;
}

// ── Shared styles ────────────────────────────────────────────
function BlockedHoursModal({ visible, rules, dark, onClose, onSave }) {
  const theme = getTheme(dark);
  const { ink, paper, earn } = theme;
  const [draft, setDraft] = useState(rules || []);
  const [start, setStart] = useState("10:00 PM");
  const [end, setEnd] = useState("7:00 AM");

  useEffect(() => {
    if (visible) setDraft(rules || []);
  }, [visible, rules]);

  const addRule = () => {
    const sM = timeToMins(start);
    const eM = timeToMins(end);
    if (sM == null || eM == null || sM === eM) {
      Alert.alert(tr("Blocked hours"), tr("Use times like 10:00 PM and 7:00 AM."));
      return;
    }
    setDraft(list => [
      ...list,
      { id: `bh_${Date.now()}`, start: minsToTime(sM), end: minsToTime(eM), enabled: true },
    ]);
  };

  const save = () => {
    onSave(draft);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={s2.backdrop}>
        <Pressable onPress={(e) => e.stopPropagation?.()} style={[s2.panel, { backgroundColor: paper.card, borderColor: ink.border }]}>
          <Text style={[s2.panelTitle, { color: ink.deep }]}>{tr("Blocked hours")}</Text>
          <Text style={[s2.panelText, { color: ink.mid }]}>
            {tr("Balance is 0 during these windows.")}
          </Text>

          <View style={{ gap: 8, marginBottom: 14 }}>
            {draft.length === 0 ? (
              <Text style={[s2.emptyText, { color: ink.faint }]}>{tr("No blocked hours yet.")}</Text>
            ) : draft.map(rule => (
              <View
                key={rule.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  padding: 12,
                  borderRadius: 14,
                  backgroundColor: paper.warm,
                  borderWidth: 1,
                  borderColor: ink.border,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: FK, fontSize: 15, color: ink.deep }}>
                    {prettyTime(rule.start)} - {prettyTime(rule.end)}
                  </Text>
                  <Text style={{ fontFamily: FB, fontSize: 11, color: ink.mid, marginTop: 2 }}>
                    {tr("Repeats every day")}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setDraft(list => list.map(r => r.id === rule.id ? { ...r, enabled: !r.enabled } : r))}
                  style={{
                    paddingVertical: 8,
                    paddingHorizontal: 12,
                    borderRadius: 12,
                    backgroundColor: rule.enabled ? earn.terraLo : ink.ghost,
                  }}
                >
                  <Text style={{ fontFamily: FK, fontSize: 12, color: rule.enabled ? earn.sage : ink.mid }}>
                    {rule.enabled ? tr("On") : tr("Off")}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setDraft(list => list.filter(r => r.id !== rule.id))}
                  style={{ paddingVertical: 8, paddingHorizontal: 8 }}
                >
                  <Text style={{ fontFamily: FK, fontSize: 18, color: "#D33A4B" }}>x</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>

          <View style={{ flexDirection: "row", gap: 10, marginBottom: 16 }}>
            {[
              ["Start", start, setStart],
              ["End", end, setEnd],
            ].map(([label, value, setter]) => (
              <View key={label} style={{ flex: 1 }}>
                <Text style={[s.label, { color: ink.faint }]}>{label === "Start" ? tr("Starts") : tr("End")}</Text>
                <TimePickerButton
                  value={value}
                  onChange={setter}
                  fallback={label === "Start" ? "10:00 PM" : "7:00 AM"}
                  dark={dark}
                  theme={theme}
                  style={{
                    width: "100%",
                    paddingVertical: 12,
                    paddingHorizontal: 12,
                    borderRadius: 13,
                    backgroundColor: paper.warm,
                    borderWidth: 1,
                    borderColor: ink.border,
                  }}
                  textStyle={{
                    color: ink.deep,
                    fontFamily: FO,
                    fontSize: 13,
                    textAlign: "center",
                  }}
                />
              </View>
            ))}
            <TouchableOpacity
              onPress={addRule}
              style={{
                alignSelf: "flex-end",
                paddingHorizontal: 16,
                height: 44,
                borderRadius: 14,
                backgroundColor: earn.deep,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontFamily: FK, fontSize: 14, color: dark ? "#0A1230" : "#fff" }}>{tr("Add")}</Text>
            </TouchableOpacity>
          </View>

          <View style={s2.actions}>
            <TouchableOpacity onPress={onClose} style={[s2.ghostBtn, { borderColor: ink.border }]}>
              <Text style={[s2.ghostText, { color: ink.mid }]}>{tr("Cancel")}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={save} style={[s2.solidBtn, { backgroundColor: earn.deep }, theme.fx.glow]}>
              <Text style={[s2.solidText, { color: dark ? "#10204A" : "#FFFFFF" }]}>{tr("Save")}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: paper.card,
    borderRadius: 16,
    padding: 20,
    borderWidth: 0.5,
    borderColor: ink.border,
  },
  label: {
    fontFamily: FB,
    fontSize: 11,
    fontWeight: "600",
    color: ink.faint,
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 8,
  },
});

const s2 = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(7,11,31,0.55)",
    alignItems: "center",
    justifyContent: "flex-end",
    padding: 16,
  },
  panel: {
    width: "100%",
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    paddingBottom: Platform.OS === "ios" ? 32 : 24,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.18,
    shadowRadius: 30,
    elevation: 18,
  },
  bottomSheetPanel: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  panelTitle: { fontFamily: FF.display, fontSize: 30, letterSpacing: -0.4, marginBottom: 8 },
  panelText: { fontFamily: FF.body, fontSize: 13, lineHeight: 20, marginBottom: 18 },
  emptyText: { fontFamily: FF.body, fontSize: 13, marginVertical: 14 },
  amountGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 18 },
  amountPill: {
    minWidth: 72,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
  },
  amountText: { fontFamily: FF.bodyMed, fontSize: 13 },
  actions: { flexDirection: "row", gap: 10, marginTop: 4 },
  quickActions: { alignItems: "stretch" },
  quickActionBtn: {
    flex: 1,
    height: 48,
    paddingVertical: 0,
    justifyContent: "center",
  },
  ghostBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: "center",
  },
  ghostText: { fontFamily: FF.bodyMed, fontSize: 14 },
  solidBtn: { flex: 1, borderRadius: 16, paddingVertical: 15, alignItems: "center" },
  solidText: { fontFamily: FF.bodyMed, fontSize: 14, color: "#fff" },
  progressTrack: { height: 6, borderRadius: 3, overflow: "hidden", marginBottom: 20 },
  progressFill: { height: "100%", borderRadius: 3 },
  footerHint: { fontFamily: FF.body, marginTop: 14, textAlign: "center", fontSize: 11 },
});


// ── Bottom nav icons ─────────────────────────────────────────
// Custom organic icon set — warm, hand-drawn character rather than the
// default stroke-glyph look. Each carries a small filled accent so it reads
// clearly at 20px and feels intentional, not templated.

// Today → a rising sun over a horizon (the start of a fresh day)
function IconToday({ color, size = 22 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <SvgCircle cx="12" cy="13" r="3.6" fill={color} />
      <Path d="M12 3.5v2.2 M5 8l1.5 1.5 M19 8l-1.5 1.5 M3.5 13H5.5 M18.5 13h2"
        stroke={color} strokeWidth={1.9} strokeLinecap="round" />
      <Path d="M3 19.5h18" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}
// Friends → two of you on the same ground line
function IconFriends({ color, size = 22 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <SvgCircle cx="8.6" cy="9" r="3.6" fill={color} />
      <SvgCircle cx="17" cy="10.2" r="2.7" fill={color} />
      <Path d="M2.5 19.5a6.100 5.200 0 0 1 12.200 0 M17.600 15.800a4.300 4 0 0 1 3.900 3.700" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}
// Profile → you, with the sky's ground line
function IconProfile({ color, size = 22 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <SvgCircle cx="12" cy="8.2" r="4" fill={color} />
      <Path d="M4.5 19.5a7.5 5.6 0 0 1 15 0" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}

const TABS = [
  { id: "today",   get label() { return tr("Today"); },   Icon: IconToday },
  { id: "friends", get label() { return tr("Friends"); }, Icon: IconFriends },
  { id: "profile", get label() { return tr("Profile"); }, Icon: IconProfile },
];

// ── Root App ─────────────────────────────────────────────────
// ── Theme toggle with spin + crossfade ──────────────────────
function ThemeToggleButton({ darkMode, onToggle, color }) {
  const spin = useRef(new Animated.Value(0)).current;
  const turns = useRef(0);

  const handle = () => {
    turns.current += 1;
    Animated.spring(spin, {
      toValue: turns.current, useNativeDriver: true, damping: 21, stiffness: 120, mass: 0.9, overshootClamping: true,
    }).start();
    onToggle();
  };

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });

  return (
    <Pop onPress={handle} hitSlop={{ top: 22, bottom: 2, left: 6, right: 6 }}
      style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={{ transform: [{ rotate }] }}>
        {darkMode ? (
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
            <SvgCircle cx="12" cy="12" r="4.5" stroke={color} strokeWidth={1.8} />
            <Path d="M12 2.5v2M12 19.5v2M4.5 4.5l1.4 1.4M18.1 18.1l1.4 1.4M2.5 12h2M19.5 12h2M4.5 19.5l1.4-1.4M18.1 5.9l1.4-1.4"
              stroke={color} strokeWidth={1.8} strokeLinecap="round" />
          </Svg>
        ) : (
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
            <Path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
              stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        )}
      </Animated.View>
    </Pop>
  );
}

// ── Bottom-nav tab with press feedback ────
// Every tab but Today is a rounded sheet lying on the sky.
const PANE_SHEET = { borderTopLeftRadius: 38, borderTopRightRadius: 38, overflow: "hidden" };

function TabItem({ tab: t, active, onPress, on, off }) {
  const pop = useSharedValue(1);
  useEffect(() => {
    if (active) pop.value = withSequence(withTiming(0.92, { duration: 80 }), withTiming(1, { duration: 140 }));
  }, [active, pop]);
  const icon = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return (
    <Press onPress={onPress} haptic="Soft" accessibilityState={{ selected: active }} style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 4 }}>
      <Reanimated.View style={icon}><t.Icon color={active ? on : off} size={22} /></Reanimated.View>
      <Text numberOfLines={1} style={{ fontFamily: FF.bodyMed, fontSize: 11, color: active ? on : off }}>{t.label}</Text>
    </Press>
  );
}

function TabBar({ tab, onTab, dark }) {
  const { ink, paper, earn } = getTheme(dark);
  const [w, setW] = useState(0);
  const idx = Math.max(0, TABS.findIndex(t => t.id === tab));
  const x = useSharedValue(idx), stretch = useSharedValue(0);
  useEffect(() => {
    x.value = withSpring(idx, { damping: 25, stiffness: 190, mass: 0.8, overshootClamping: true });
    stretch.value = withSequence(withTiming(1, { duration: 110 }), withTiming(0, { duration: 160 }));
  }, [idx, x, stretch]);
  const blob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * w }, { scaleX: 1 + stretch.value * 0.14 }, { scaleY: 1 - stretch.value * 0.1 }] }));
  return (
    <View style={{
      padding: 7, borderRadius: 38, backgroundColor: paper.card,
      borderWidth: dark ? 1 : 0, borderColor: ink.border,
      shadowColor: "#0E1B3D", shadowOffset: { width: 0, height: 12 }, shadowOpacity: dark ? 0.5 : 0.14, shadowRadius: 26, elevation: 8,
    }}>
      <View style={{ flexDirection: "row", height: 60 }} onLayout={(e) => setW(e.nativeEvent.layout.width / TABS.length)}>
        <Reanimated.View style={[{ position: "absolute", left: 0, top: 0, bottom: 0, width: w, borderRadius: 30, backgroundColor: earn.deep }, blob]} />
        {TABS.map(t => (
          <TabItem key={t.id} tab={t} active={tab === t.id} onPress={() => onTab(t.id)} on={dark ? "#0A1230" : "#FFFFFF"} off={ink.mid} />
        ))}
      </View>
    </View>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Onest_400Regular, Onest_600SemiBold, Onest_700Bold, Onest_800ExtraBold,
    Unbounded_700Bold, Unbounded_800ExtraBold,
  });

  const [screen,      setScreen]      = useState("loading");
  const [tab,         setTab]         = useState("today");
  const [tasks,       setTasks]       = useState([]);
  const [taskHistory, setTaskHistory] = useState([]);
  const [credits,     setCredits]     = useState({ balance: 0, earned: 0, spent: 0 });
  const [overlay,     setOverlay]     = useState(null);
  const [secLeft,     setSecLeft]     = useState(0);
  // Minutes of earned screen time actually used today. Read from the local
  // ledger on mount and on foreground, incremented live by the drain tick.
  const [spentToday,  setSpentToday]  = useState(0);
  // Seconds behind `spentToday`, so the minute figure is derived rather than
  // repeatedly re-rounded. Re-seeded from the ledger on every hydrate.
  const spentSecRef = useRef(0);

  const [userId,         setUserId]         = useState(null);
  const [onboarding,     setOnboarding]     = useState(false);
  const [signInOnly,     setSignInOnly]     = useState(false); // returning user (skip questionnaire)
  const [appMode,        setAppMode]        = useState("personal"); // 'personal' | 'parent' | 'child'
  const [childBlockMode, setChildBlockMode] = useState("categories"); // 'categories' | 'custom'
  const [forceUpdate,        setForceUpdate]        = useState(false);
  const [updateStoreUrl,     setUpdateStoreUrl]     = useState(null);
  // Dev escape hatch out of the update gate. Persisted, because the gate
  // re-checks on every foreground and returns before every other screen — a
  // session-only flag would re-lock on the next cold start.
  const updateOverrideRef = useRef(false);
  const [showBlockedApps,    setShowBlockedApps]    = useState(false);
  const [showBlockedHours,   setShowBlockedHours]   = useState(false);
  const [firstTimeBlockedApps, setFirstTimeBlockedApps] = useState(false);
  // A brand-new personal account that has not yet had its first-run sequence
  // (pick apps to block, then the tour). Deliberately a QUEUE rather than an
  // immediate trigger — see the effect that drains it.
  const [pendingFirstRun,      setPendingFirstRun]      = useState(false);
  const introDone = useIntroDone();
  const timingTip = useTip("timing_note");
  const [tour, setTour] = useState(null); // "first" (new account) | "update" (what's new)
  const [burst, setBurst] = useState(0); // bump when time is unlocked
  const arrive = useSharedValue(1); // 0 = outside the tour's door, 1 = in the app
  const arrival = useArrival(arrive);
  const [todayRun, setTodayRun] = useState(0); // bump to replay Today's entrance
  const todayScrollRef = useRef(null); // so the tour can reset Today to the top
  const [showReviewPrompt,   setShowReviewPrompt]   = useState(false);
  // Asks for a review if one is due. reviewPrompt.js owns the spacing (up to
  // three a year, 90+ days apart) and records the ask, so any number of
  // triggers can call this without double-showing the screen.
  const askForReviewIfDue = useCallback(() => {
    claimReviewPrompt().then(ok => { if (ok) setShowReviewPrompt(true); }).catch(() => {});
  }, []);
  const [showUsernameSetup,  setShowUsernameSetup]  = useState(false);
  const [userEmail,          setUserEmail]          = useState("");
  const [myUsername,         setUserName]           = useState("");
  const [screenTimeStatus,   setScreenTimeStatus]   = useState("unknown");
  const [childSwipeLocked,   setChildSwipeLocked]   = useState(false);
  const [blockedHours,       setBlockedHours]       = useState([]);
  const [blockedHoursActive, setBlockedHoursActive] = useState(false);
  const visibleTaskDayRef = useRef(todayKey());
  // ── Entitlement ──────────────────────────────────────────────
  // Personal accounts are free, with no limits, until pricing returns (after
  // 30 Jan 2027). Family is still subscribe-to-start, so subProAccess decides
  // the parent paywall below. Children are entitled through their parent.
  const {
    proAccess: subProAccess,
    resolved: subResolved,
    offerings: subOfferings,
    purchase: subPurchase,
    restore: subRestore,
    refresh: subRefresh,
    introEligible: subIntroEligible,
    entitled: subEntitled,
  } = useSubscription(userId);
  const proAccess = appMode !== "parent" || subProAccess;
  // Owned here rather than inside ProfileScreen because the paywall branch
  // below returns before ProfileScreen ever mounts, and the paywall is the
  // only surface a cohort participant can reach.
  const [redeemOnPaywall, setRedeemOnPaywall] = useState(false);
  // The picker caps free accounts and the shield treats them differently, so
  // the native side has to know nobody is on a limited plan.
  useEffect(() => { setProStatus(proAccess); }, [proAccess]);
  // ── Daily loop (personal accounts) ───────────────────────────
  // Plan → start → prove → claim. The hook only says whether apps must stay
  // locked; the shield effect and unlockAndArmBalance below act on it.
  const loopEnabled = screen === "app" && appMode === "personal";
  const pact = usePact({ userId, enabled: loopEnabled });
  const [pactWith, setPactWith] = useState(null);     // a friend to offer one to
  const [pactLater, setPactLater] = useState(null);   // an invitation put aside; its row stays on Today
  const loop = useDailyLoop({ userId, enabled: loopEnabled, family: appMode !== "personal", held: pact.held });
  const loopLockedRef = loop.lockedRef;
  const [startTask,  setStartTask]  = useState(null);  // choosing how to do it
  const [proofTask,  setProofTask]  = useState(null);  // finished, being proven
  const [rewardOpen, setRewardOpen] = useState(false);
  const [postable, setPostable] = useState(null); // a filmed task, just proven
  const [planBusy,   setPlanBusy]   = useState(false);
  const [repeatable, setRepeatable] = useState([]);    // last planned day's tasks
  // Blocked hours also hold the shield up whatever the balance is. A ref, so unlockAndArmBalance can check it from any closure.
  const hardLockRef = useRef(false);
  hardLockRef.current = blockedHoursActive;
  const [darkMode,       setDarkMode]       = useState(false);

  const secRef          = useRef(0);
  const tickRef         = useRef(null);
  const tabRef          = useRef(tab);
  const swipeBlockedRef = useRef(false);
  const appActiveRef    = useRef(true);   // true while app is foregrounded
  const processedAuthUrlRef = useRef("");
  // Same job for drift://add-friend links. Without it a redelivered URL sends
  // a second friend request — and SceneDelegate now deliberately replays
  // cold-launch links, so redelivery is expected rather than exotic.
  const processedInviteUrlRef = useRef("");
  useEffect(() => { tabRef.current = tab; }, [tab]);
  // Which tabs people actually visit. trackScreen has existed since analytics
  // landed but nothing called it, so "which features do participants use"
  // (asked for by the Johns Hopkins pilot) had no answer. The launch visit to
  // Today fires before identify() and is dropped; app_opened covers it.
  useEffect(() => { trackScreen(tab); }, [tab]);

  // Mirror the latest persisted-state values into refs so any async closure
  // (intervals, timeouts, AppState handlers) can persist without clobbering
  // newer state. Fixes stale-closure overwrites of tasks/xp from the timer.
  const tasksRef       = useRef([]);
  const taskHistoryRef = useRef([]);
  const creditsRef     = useRef({ balance: 0, earned: 0, spent: 0 });
  const userIdRef      = useRef(null);
  const appModeRef     = useRef("personal"); // gates the personal screen-time subsystem
  const setChildSwipeLockedNow = useCallback((locked) => {
    const next = !!locked;
    swipeBlockedRef.current = next;
    setChildSwipeLocked(next);
  }, []);

  // ── Tab filmstrip animation ──────────────────────────────────
  // The tabs live in a horizontal row that translates. translateX follows
  // the finger during a swipe and springs to the active tab on release, so the
  // motion always matches the direction you swiped.
  const TAB_W   = Dimensions.get("window").width;
  const tabIdx  = TABS.findIndex(t => t.id === tab);
  const slideX  = useRef(new Animated.Value(-Math.max(0, tabIdx) * TAB_W)).current;

  // Animate to the active tab whenever it changes (taps, swipe-cross, or
  // programmatic navigation like session-complete → Today).
  useEffect(() => {
    const idx = Math.max(0, TABS.findIndex(t => t.id === tab));
    Animated.spring(slideX, {
      toValue: -idx * TAB_W,
      useNativeDriver: true,
      tension: 80,
      friction: 13,
      overshootClamping: true,
    }).start();
  }, [tab, TAB_W]);

  // Block tab swipes whenever an overlay/popup/nested swipe UI is active.
  useEffect(() => {
    swipeBlockedRef.current =
      !!overlay ||
      showBlockedApps ||
      showBlockedHours ||
      childSwipeLocked;
  }, [overlay, showBlockedApps, showBlockedHours, tab, childSwipeLocked]);

  const stopTick = () => { if (tickRef.current) clearInterval(tickRef.current); };

  // Swipe between tabs — the filmstrip (slideX) tracks the finger live and
  // snaps to a neighbouring tab on release based on travel/velocity.
  const settleTab = (idx) => {
    Animated.spring(slideX, {
      toValue: -idx * TAB_W,
      useNativeDriver: true,
      tension: 80,
      friction: 13,
      overshootClamping: true,
    }).start();
  };
  const tabSwipe = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gs) => {
        if (swipeBlockedRef.current) return false;
        // Require a clearly-horizontal gesture so vertical scrolls and sliders
        // keep their own gestures.
        return Math.abs(gs.dx) > Math.abs(gs.dy) * 2.5 && Math.abs(gs.dx) > 24;
      },
      onPanResponderTerminationRequest: () => true,
      onShouldBlockNativeResponder: () => false,
      onPanResponderMove: (_, gs) => {
        if (swipeBlockedRef.current) return;
        const idx = Math.max(0, TABS.findIndex(t => t.id === tabRef.current));
        const minX = -(TABS.length - 1) * TAB_W;
        let x = -idx * TAB_W + gs.dx;
        // Rubber-band resistance past the first/last tab.
        if (x > 0)    x = x * 0.3;
        if (x < minX) x = minX + (x - minX) * 0.3;
        slideX.setValue(x);
      },
      onPanResponderRelease: (_, gs) => {
        if (swipeBlockedRef.current) return;
        const idx = Math.max(0, TABS.findIndex(t => t.id === tabRef.current));
        const last = TABS.length - 1;
        // A short flick OR a long drag both count, in the swiped direction.
        const wantNext = gs.dx < -60 || gs.vx < -0.3;
        const wantPrev = gs.dx >  60 || gs.vx >  0.3;
        let target = idx;
        if (wantNext && idx < last) target = idx + 1;
        else if (wantPrev && idx > 0) target = idx - 1;

        if (target !== idx) {
          // setTab fires the [tab] effect which springs to the new position.
          setTab(TABS[target].id);
        } else {
          // No change — snap back to where we were.
          settleTab(idx);
        }
      },
      onPanResponderTerminate: () => {
        const idx = Math.max(0, TABS.findIndex(t => t.id === tabRef.current));
        settleTab(idx);
      },
    })
  ).current;

  // ── Screen time drains ONLY on blocked-app usage ──
  //
  // The single source of drain is the DeviceActivityMonitor extension, which
  // counts time spent in the apps the user picked and records it in the App
  // Group; consumeUsedSeconds() hands JS the delta since the last read.
  //
  // There is deliberately NO wall-clock drain anywhere. Drift used to charge
  // "time since Drift was last in the foreground" whenever iOS had not yet
  // reported usage, which billed a locked phone, a phone in a drawer, and time
  // in apps the user never blocked. The cost of usage-only counting is lag:
  // iOS records usage at checkpoints (a minute apart), so the visible balance
  // can trail real use by up to one step. Enforcement does not lag — the
  // extension shields at the exact threshold on its own.
  //
  // Without native blocking (Expo Go, Android, the simulator) nothing can see
  // blocked-app usage, so nothing drains.

  const startTick = (initialSec) => {
    stopTick();
    secRef.current = initialSec;
    // Sync the displayed value immediately so the header doesn't show stale
    // balance for up to a second after a task completes / session ends.
    setSecLeft(initialSec);
    // (No setInterval — drain comes from native usage, see above.)
  };

  // Foreground display sync: poll for native usage deltas (e.g. a checkpoint
  // that landed while Drift was backgrounded) and refresh the visible timer.
  // consumeUsedSeconds() returns 0 when native blocking is unavailable.
  useEffect(() => {
    if (screen !== "app") return;
    const tick = async () => {
      const used = await consumeUsedSeconds();
      if (used > 0) drainBy(used);
      setSecLeft(secRef.current);
    };
    tick();
    const i = setInterval(tick, 1000);
    return () => clearInterval(i);
  }, [screen, drainBy]);


  // ── Screen-time drain (works across background AND full kill) ──
  //
  // The extension keeps counting while Drift is backgrounded or killed, so
  // every entry point (launch, foreground, the 1s tick, background refresh)
  // just collects consumeUsedSeconds(). The native counter only advances on
  // read, so whichever path reads first charges it and the rest see 0.
  //
  // True once the launch drain has subtracted usage recorded while Drift was
  // closed. After that the LOCAL balance is strictly fresher than anything the
  // server can hand back during this boot, because the drain's write-back is
  // fire-and-forget. Guards the two restore sites below — see the comment there.
  const launchDrainAppliedRef = useRef(false);
  // Usage seconds the launch drain read but could not apply yet (balance not
  // hydrated). Reading advances the native counter, so dropping these would
  // mean that usage is never billed.
  const pendingDrainSecRef = useRef(0);
  const nativeArmFailedSecondsRef = useRef(null);

  // Returns true when the drain was applied (or was legitimately unnecessary),
  // false when it could not be applied and the caller must retry.
  const drainBy = useCallback((elapsedSec) => {
    if (elapsedSec <= 0) return true;
    if (loopLockedRef.current) return true; // shield is up; nothing is being spent
    const prevSec = secRef.current;
    // Zero balance: nothing to take. Distinguishing "empty" from "not loaded
    // yet" is the caller's job via the hydration ordering — from here both look
    // the same, so report not-applied and let the retry effect sort it out.
    if (prevSec <= 0) return false;
    const rem = Math.max(0, prevSec - elapsedSec);
    const usedSec = prevSec - rem;
    secRef.current = rem;
    setSecLeft(rem);
    setCredits(c => {
      const nb = rem > 0 ? Math.ceil(rem / 60) : 0;
      const usedMin = Math.floor(usedSec / 60);
      const nc = { ...c, balance: nb, balanceSec: rem, spent: Math.min(c.earned, c.spent + usedMin) };
      persist({ credits: nc });
      return nc;
    });
    // Push the spent-down balance to the server too. Without this, the server
    // still holds the pre-drain balance and resurrects it on the next launch
    // (boot restore trusts server balanceSeconds > 0 over fresher local state).
    // The running monitor has already counted this usage and still ends at the
    // right moment, so move what it's "armed for" along with the balance. If the
    // two differ, the shield effect re-arms, which restarts iOS's count and
    // throws away whatever was watched since the last checkpoint.
    if (rem > 0) {
      const still = Math.max(60, rem);
      setLastArmedSeconds(v => (v > 0 ? still : v));
      AsyncStorage.getItem("drift_last_armed_seconds")
        .then(v => { if (Number(v) > 0) return AsyncStorage.setItem("drift_last_armed_seconds", String(still)); })
        .catch(() => {});
    }
    if (userIdRef.current) {
      syncProfileStats(userIdRef.current, { balanceSeconds: rem }).catch(() => {});
      // Per-day spend ledger, separate from credits.spent — that one is a
      // session total that boot-restore zeroes, so it can't answer "today".
      // Writes are local and throttled; see screenTimeStats.js.
      recordSpend(userIdRef.current, usedSec).catch(() => {});
      // Accumulate in SECONDS and derive minutes. Folding the displayed minute
      // count back into seconds each tick throws away the remainder, and since
      // drain ticks are only a few seconds apart almost every increment would
      // round to zero — the number would sit near-still all day.
      spentSecRef.current += usedSec;
      const mins = Math.floor(spentSecRef.current / 60);
      setSpentToday(prev => (prev === mins ? prev : mins));
    }
    // Local notifications: alert when time just ran out, or warn when crossing
    // below ~2 min. (Fires on the next drain/reconcile while the app is alive.)
    // notifyOutOfTime/notifyLowTime are latched internally, so calling them on
    // every drain tick still yields ONE notification per depletion episode.
    if (rem <= 0) {
      notifyOutOfTime();
    } else if (prevSec <= 0) {
      // Back in credit — re-arm so the next depletion notifies again.
      resetTimeNotices();
    } else if (prevSec > 120 && rem <= 120) {
      notifyLowTime(Math.ceil(rem / 60));
    }
    return true;
  }, []);

  // Reliability: on launch/foreground, (a) prompt once if Family Controls
  // authorization was revoked in Settings, and (b) re-arm the DeviceActivity
  // monitor if we still have a balance but the OS monitor is gone (e.g. after a
  // device reboot, which drops active monitors). Uses only existing native
  // methods — no new Swift.
  const authPromptShownRef = useRef(false);
  const reconcileMonitoring = useCallback(async () => {
    // Only personal accounts enforce the shield here. Parents are never blocked;
    // child enforcement is wired with the family economy (later phase).
    if (appModeRef.current !== "personal") return;
    if (!isNativeBlockingAvailable()) return;
    let diag;
    try { diag = await getDiagnostics(); } catch { return; }
    if (!diag) return;

    // (a) Auth revoked — prompt once (non-blocking) to re-grant. Use the
    // canonical auth status (same source the rest of the app trusts) rather than
    // diag.authStatus, whose format differs and was firing this prompt on every
    // open even when access WAS already granted.
    //
    // On a cold launch AuthorizationCenter reports .notDetermined for a moment
    // before it has loaded the real state, so a single read said "not approved"
    // on every fresh open even with access granted — the popup users kept
    // seeing. Re-read a few times before believing a non-approved answer.
    let authStatus = "unknown";
    for (let i = 0; i < 4; i++) {
      try { authStatus = await getScreenTimeAuthStatus(); } catch { authStatus = "unknown"; }
      if (authStatus === "approved") break;
      await new Promise(r => setTimeout(r, 750));
    }
    if (authStatus !== "approved") {
      // Only prompt on a KNOWN non-approved state — never on an unknown/failed read.
      if (!authPromptShownRef.current && authStatus !== "unknown") {
        authPromptShownRef.current = true;
        // At most once a day. The ref only lasts one process, so on its own it
        // re-nagged on every cold launch.
        const last = Number(await AsyncStorage.getItem("drift_st_auth_prompt_at").catch(() => 0)) || 0;
        if (Date.now() - last < 24 * 3600_000) return;
        AsyncStorage.setItem("drift_st_auth_prompt_at", String(Date.now())).catch(() => {});
        Alert.alert(
          tr("Screen Time access needed"),
          tr("Drift can't block apps until you re-enable Screen Time access in Settings → Screen Time."),
          [
            { text: tr("Later"), style: "cancel" },
            { text: tr("Open Settings"), onPress: () => { try { Linking.openSettings?.(); } catch {} } },
          ],
        );
      }
      return; // can't arm without authorization
    }
    authPromptShownRef.current = false; // reset once access is back
    AsyncStorage.removeItem("drift_st_auth_prompt_at").catch(() => {});

    // (b) Re-arm if a positive balance exists but no balance monitor is active.
    if (blockedHoursActive || loopLockedRef.current) return; // these manage the shield themselves
    const sec = Math.max(0, secRef.current);
    const monitors = Array.isArray(diag.activeMonitors) ? diag.activeMonitors : [];
    if (sec > 0 && !monitors.includes("drift.balance")) {
      startBalanceMonitoring(sec).catch(() => {});
    }
  }, [blockedHoursActive]);

  // Shield as soon as a drain empties the balance, rather than waiting for the
  // shield-sync effect's next render.
  const shieldIfEmpty = useCallback(async () => {
    if (appModeRef.current === "personal" && secRef.current <= 0 && shieldStateRef.current !== "on") {
      await applyBlocking([]).catch(() => {});
      shieldStateRef.current = "on";
    }
  }, []);

  // 1. Foregrounding: charge blocked-app usage iOS recorded while we were away.
  // Time spent away from Drift is NOT charged by itself — the phone may have
  // been locked, or in apps the user never blocked.
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (next) => {
      if (next !== "active") {
        appActiveRef.current = false;
        stopTick();
        return;
      }
      appActiveRef.current = true;
      if (screen !== "app") return;
      // Retry any balance/XP writes that failed while offline.
      if (userIdRef.current) flushPendingStats(userIdRef.current).catch(() => {});
      const used = await consumeUsedSeconds();
      if (used > 0) drainBy(used);
      await shieldIfEmpty();
    });
    return () => { sub.remove(); stopTick(); };
  }, [screen, drainBy, shieldIfEmpty]);

  // 2. Launch-time catch-up: charge blocked-app usage recorded while Drift was
  // closed.
  const launchDrainRanRef = useRef(false);
  useEffect(() => {
    if (screen !== "app" || launchDrainRanRef.current) return;
    launchDrainRanRef.current = true;
    (async () => {
      try {
        const used = await consumeUsedSeconds();
        if (used <= 0) return;
        // drainBy is a no-op when the balance hasn't hydrated yet (it bails on
        // secRef.current <= 0). The read above already advanced the native
        // counter, so hold the seconds for the retry below instead of losing
        // them.
        if (!drainBy(used)) {
          pendingDrainSecRef.current += used;
          return;
        }
        launchDrainAppliedRef.current = true;
        await shieldIfEmpty();
      } catch {}
    })();
  }, [screen, drainBy, shieldIfEmpty]);

  // Retry a launch drain that couldn't be applied because the balance landed
  // after it ran. Fires when secLeft first becomes non-zero.
  useEffect(() => {
    if (!pendingDrainSecRef.current || secLeft <= 0) return;
    const owed = pendingDrainSecRef.current;
    pendingDrainSecRef.current = 0;
    if (drainBy(owed)) launchDrainAppliedRef.current = true;
  }, [secLeft, drainBy]);

  useEffect(() => {
    AsyncStorage.getItem("drift_dark_mode").then(v => {
      if (v === "1") setDarkMode(true);
      // Push the restored theme to the App Group at every boot so the shield
      // stays in sync even for users who never touch the toggle again.
      setAppearance(v === "1").catch(() => {});
    });
  }, []);

  useEffect(() => {
    if (screen !== "app") return;
    const refreshVisibleTasksForDay = async () => {
      const day = todayKey();
      if (day === visibleTaskDayRef.current) return;
      visibleTaskDayRef.current = day;
      const allCached = userId ? await cache.loadTasks(userId).catch(() => []) : tasks;
      setTasks(collapseDuplicateTasks((allCached || []).filter(t => isTodayTask(t, day))).kept);
    };
    const id = setInterval(refreshVisibleTasksForDay, 60_000);
    return () => clearInterval(id);
  }, [screen, userId, tasks]);

  useEffect(() => {
    if (!userId) return;
    AsyncStorage.getItem(`drift_blocked_hours_${userId}`)
      .then(v => {
        const parsed = JSON.parse(v || "[]");
        setBlockedHours(Array.isArray(parsed) ? parsed : []);
      })
      .catch(() => {});
  }, [userId]);

  useEffect(() => {
    const update = () => setBlockedHoursActive(isBlockedHourNow(blockedHours));
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, [blockedHours]);

  // Shared path for password sign-in, OAuth sign-in, and verified email links.
  const ONBOARDING_TASKS = {
    make_bed:         { title: tr("Make your bed"),        cat: "life",        minutes: 2 },
    workout:          { title: tr("Work out"),             cat: "physical",    minutes: 30 },
    read:             { title: tr("Read"),                 cat: "learning",    minutes: 20 },
    meditate:         { title: tr("Meditate"),             cat: "life",        minutes: 10 },
    journal:          { title: tr("Journal"),              cat: "life",        minutes: 10 },
    walk:             { title: tr("Go for a walk"),        cat: "outdoor",     minutes: 15 },
    clean:            { title: tr("Clean / tidy up"),      cat: "life",        minutes: 15 },
    study:            { title: tr("Study"),                cat: "learning",    minutes: 30 },
    cook:             { title: tr("Cook a meal"),          cat: "life",        minutes: 20 },
    stretch:          { title: tr("Stretch"),              cat: "physical",    minutes: 5 },
    no_phone_morning: { title: tr("No phone for 1 hour"),  cat: "life",        minutes: 60 },
    practice:         { title: tr("Practice a skill"),     cat: "learning",    minutes: 20 },
  };

  // Server-authoritative task restore. Mirrors the boot path so an IN-APP
  // sign-in (which does not remount the component) rehydrates tasks + history
  // exactly like a cold launch. Without this, signing out and back in leaves
  // the task list empty until the app is fully restarted.
  const hydrateTasksFromServer = useCallback(async (uid) => {
    if (!uid) return false;
    const deletedIds = await loadDeletedIds(uid).catch(() => new Set());
    let cachedTasks = [];
    try {
      cachedTasks = (await cache.loadTasks(uid)).filter(t => !deletedIds.has(t.id));
    } catch {}
    try {
      const remote = await fetchTasks(uid);
      if (!remote) return false;
      // Re-attach client-only fields (e.g. recurringTemplateId) that the server
      // doesn't store, so materialized recurring instances keep their identity.
      const remoteHydrated = rehydrateClientFields(remote, cachedTasks);
      const today = remoteHydrated.filter(t => isTodayTask(t) && !deletedIds.has(t.id));
      const remoteIds = new Set(remoteHydrated.map(t => t.id));
      const localOnly = cachedTasks.filter(t => !remoteIds.has(t.id) && isTodayTask(t));
      // Collapse any leftover duplicate instances from the old dedup bug and
      // tombstone the extras so they stop coming back.
      const { kept: merged, removedIds: dupeIds } = collapseDuplicateTasks([...today, ...localOnly]);
      setTasks(merged);
      cache.saveTasks(uid, mergeTaskRecords(cachedTasks, remoteHydrated, localOnly)
        .filter(t => !dupeIds.includes(t.id)));
      dupeIds.forEach(dupId => {
        addDeletedId(uid, dupId).catch(() => {});
        softDeleteTask(uid, dupId).catch(() => {});
      });
      // remoteHydrated, not remote: the raw rows have no recurringTemplateId
      // (it's a client-only field), and history is one of the inputs to the
      // recurring dedup check — raw rows there make completed recurring tasks
      // invisible to it, so they get materialized a second time.
      const allDone = remoteHydrated.filter(t => t.done);
      setTaskHistory(prev => mergeCompletedTasks(prev, allDone));
      // Retry-sync any local-only tasks now that we're online.
      for (const lt of localOnly) {
        try {
          const saved = await insertTask(uid, lt);
          // Rejected by the per-template-per-day index: the server already has
          // this occurrence under another id. Tombstone our copy so it stops
          // being retried (and re-rendered) on every launch.
          if (saved?.duplicate) {
            setTasks(prev => prev.filter(t => t.id !== lt.id));
            addDeletedId(uid, lt.id).catch(() => {});
            continue;
          }
          if (saved?.id && saved.id !== lt.id) {
            setTasks(prev => prev.map(t => t.id === lt.id ? { ...t, id: saved.id } : t));
          }
        } catch (e) { console.warn("retry insertTask:", e?.message); }
      }
      // Report whether the account actually HAS tasks (not just that the fetch
      // succeeded) — the caller uses this to decide whether to seed onboarding
      // picks. A brand-new account returns false here so seeding still runs.
      return remote.length > 0 || merged.length > 0;
    } catch (e) { console.warn("hydrateTasksFromServer:", e?.message); return false; }
  }, []);

  const completeAuthenticatedUser = useCallback(async (user, answers = {}) => {
    const authUser = user?.id ? user : (await safeGetSession())?.data?.session?.user;

    // Both failure paths below MUST route the user somewhere. This function is
    // the last thing onboarding calls, so a bare `return` leaves the final slide
    // on screen forever — which is exactly what the "Getting it all set up for
    // you" spinner-that-never-ends was, and why "Not now" appeared to do nothing.
    // Neither symptom produced an error, because nothing was reported.
    const backToSignIn = async () => {
      const hasOnboarded = await AsyncStorage.getItem("drift_onboarded").catch(() => null);
      setSignInOnly(hasOnboarded === "1");
      setOnboarding(true);
    };

    if (!authUser?.id) {
      console.warn("completeAuthenticatedUser: no session and no user — returning to sign-in");
      track("onboarding_complete_no_session");
      Alert.alert(
        tr("Couldn't finish signing you in"),
        tr("Your session didn't stick. Please sign in again — nothing you set up was lost."),
      );
      await backToSignIn();
      return;
    }

    // Phone users confirm via SMS OTP (phone_confirmed_at), email users via
    // email link/code (email_confirmed_at). confirmed_at covers either, but we
    // check all three so neither method is wrongly treated as unverified.
    const isVerified = !!(authUser.email_confirmed_at || authUser.phone_confirmed_at || authUser.confirmed_at);
    if (!isVerified) {
      markSignOutRequested();
      await supabase.auth.signOut().catch(() => {});
      Alert.alert(tr("Verify your account"), tr("Confirm your email or phone number before continuing."));
      await backToSignIn();
      return;
    }

    setUserId(authUser.id);
    setUserEmail(authUser.email ?? "");
    // Persist the pre-signup onboarding answers for analytics (fire-and-forget).
    saveOnboardingResponses(authUser.id, answers).catch(() => {});
    // Load stats immediately so they show on FIRST login. Previously only
    // the boot path loaded these, so a fresh sign-in showed zeros until the app
    // was closed and reopened.
    try {
      const stats = await fetchProfileStats(authUser.id);
      // Skipped once the launch drain has run. Two boot paths race to set the
      // balance: the drain (persisted state minus blocked-app usage recorded
      // while the app was closed) and this restore. The drain's write-back through
      // syncProfileStats is fire-and-forget, and fetchProfileStats caches for
      // 20s — so this can easily hand back the PRE-drain figure and silently
      // undo the subtraction. That is the other half of "closing the app
      // sometimes doesn't lower the counter".
      //
      // The local value is strictly fresher here by construction, so it wins.
      // The cost is that time earned on another device during this same boot
      // is deferred to the next foreground refresh, which is the right trade:
      // under-crediting for a few seconds beats not charging at all.
      if (stats?.balanceSeconds > 0 && !launchDrainAppliedRef.current) {
        setCredits({
          balance: Math.ceil(stats.balanceSeconds / 60),
          balanceSec: stats.balanceSeconds,
          earned: Math.ceil(stats.balanceSeconds / 60),
          spent: 0,
        });
        secRef.current = stats.balanceSeconds;
        setSecLeft(stats.balanceSeconds);
      }
    } catch {}
    let acctType = answers?.account_type || "personal";
    try {
      const { data: prof } = await cached(`drift_profile_${authUser.id}`, 30_000, () =>
        supabase
          .from("profiles").select("username, account_type").eq("id", authUser.id).maybeSingle()
      );
      // Server is the source of truth for account type (immutable once set).
      if (prof?.account_type) acctType = prof.account_type;
      if (acctType === "child") disableAnalytics();
      if (prof?.username) {
        setUserName(prof.username);
        AsyncStorage.setItem("drift_username", prof.username);
        // OAuth/Google users get a placeholder ("drifter" + random) from the DB
        // trigger. Force personal/parent users through username setup so nobody
        // is left as "drifter____". Children keep their auto username (they're
        // shown by display name), so never prompt them.
        if (acctType !== "child" && /^drifter[a-z0-9]{6,}$/i.test(prof.username)) {
          setShowUsernameSetup(true);
        }
      } else if (acctType !== "child") {
        // No profile row / username at all — also force setup (non-children).
        setShowUsernameSetup(true);
      }
    } catch {}
    setAppMode(acctType);
    await drawVeil(); // sign-up clears into whatever comes next, once that has loaded
    setOnboarding(false);
    setSignInOnly(false);
    const hadOnboarded = await AsyncStorage.getItem("drift_onboarded");
    await AsyncStorage.setItem("drift_onboarded", "1");

    // Personal accounts restore/seed their own task list and pick blocked apps.
    // Parent (management) and child accounts use their own shells and skip all
    // of this — their task/economy plumbing is handled there.
    if (acctType === "personal") {
      // Restore existing tasks from the server on every sign-in (returning user
      // or new device). For a brand-new account it's a cheap no-op.
      const hadRemoteTasks = await hydrateTasksFromServer(authUser.id);
      const pickedTasks = answers?.tasks || [];
      if (pickedTasks.length > 0 && !hadOnboarded && !hadRemoteTasks) {
        const seeded = pickedTasks
          .filter(id => ONBOARDING_TASKS[id])
          .map(id => {
            const t = ONBOARDING_TASKS[id];
            return {
              id: makeUuid(),
              title: t.title,
              cat: t.cat,
              minutes: t.minutes,
              done: false,
              credits: 0,
              xp: 0,
              aiCheck: true,
              aiValued: false,
              aiReasoning: "",
              task_date: todayKey(),
              createdAt: new Date().toISOString(),
            };
          });
        if (seeded.length > 0) {
          setTasks(seeded);
          persist({ tasks: seeded });
          seeded.forEach(t => insertTask(authUser.id, t).catch(() => {}));
          cacheFullTasks(authUser.id, seeded);
        }
      }
    }
    setScreen("app");
    // Queue the first-run sequence; do NOT open it here. It has to wait for the
    // paywall to clear — see the draining effect below.
    if (acctType === "personal" && !hadOnboarded && !signInOnly) {
      setPendingFirstRun(true);
    }
    if (acctType === "personal") {
      // A new account gets the tutorial instead of the "what's new" tour.
      if (answers?.account_type) markWhatsNewSeen(authUser.id);
      else if (await whatsNewDue(authUser)) setTour("update");
    }
  }, [signInOnly]);

  /**
   * First-run sequence: pick the apps to block, then the tour.
   *
   * This fires only once the user actually has access, which puts it AFTER the
   * paywall rather than before it. Two reasons:
   *
   *   1. It is premium onboarding, not a preview. The blocked-apps picker asks
   *      for the Screen Time permission and the tour explains features nobody
   *      can use yet — spending both on someone who then hits a paywall burns
   *      the two highest-intent minutes a user will ever give us on content
   *      they cannot act on.
   *   2. The first session after purchase is where early churn is decided. A
   *      new subscriber who never reaches the core action — apps actually
   *      locked — churns before the first renewal. Landing them straight in
   *      the picker is the shortest path to that moment.
   *
   * Until this fix the ordering was accidental: the modal was opened at signup
   * and merely happened to be hidden behind the paywall's full-screen render.
   */
  useEffect(() => {
    if (!pendingFirstRun) return;
    if (screen !== "app" || appMode !== "personal") return;
    // Let them land in the app first.
    const id = setTimeout(() => {
      setPendingFirstRun(false);
      setFirstTimeBlockedApps(true);
      setShowBlockedApps(true);
    }, 1300);
    return () => clearTimeout(id);
  }, [pendingFirstRun, screen, appMode]);

  // Supabase email confirmation links open here before a user is signed in.
  // Deep-link friend invites — drift://add-friend/[username]
  useEffect(() => {
    const handleAuthUrl = async (url) => {
      if (!url || processedAuthUrlRef.current === url) return;
      const result = await handleSupabaseAuthCallback(url);
      if (!result.handled) return;
      processedAuthUrlRef.current = url;
      if (result.error) {
        Alert.alert(tr("Could not verify email"), result.error.message || tr("Open the latest verification email and try again."));
        return;
      }
      await completeAuthenticatedUser(result.user);
    };
    Linking.getInitialURL().then(handleAuthUrl);
    const sub = Linking.addEventListener("url", ({ url }) => handleAuthUrl(url));
    return () => sub.remove();
  }, [completeAuthenticatedUser]);

  useEffect(() => {
    const handleUrl = async (url) => {
      if (!url || !userId) return;
      const m = url.match(/add-friend\/([A-Za-z0-9_]+)/);
      if (!m) return;
      // Claim the URL before any await. Two deliveries can land in the same
      // tick, and marking it after the network round-trip would let both
      // through — which is a duplicate friend request, visible to the
      // recipient.
      if (processedInviteUrlRef.current === url) return;
      processedInviteUrlRef.current = url;
      const username = m[1].toLowerCase();
      try {
        const { data: profile } = await rateLimited(`friend_lookup_${userId}`, { limit: 30, windowMs: 60_000 }, () =>
          cached(`profile_lookup_${username}`, 30_000, () =>
            supabase
              .from("profiles").select("id, username")
              .ilike("username", username).maybeSingle()
          )
        );
        if (!profile) { Alert.alert(tr("Not found"), tr("@{{username}} isn't on Drift yet.", { username })); return; }
        if (profile.id === userId) { Alert.alert(tr("That's you"), tr("You can't add yourself.")); return; }
        await rateLimited(`friend_request_${userId}`, { limit: 20, windowMs: 60_000 }, () => requestFriend(userId, profile.id));
        Alert.alert(tr("Request sent"), tr("Friend request sent to @{{username}}.", { username }));
      } catch (e) { Alert.alert(tr("Error"), e?.message || tr("Try again.")); }
    };
    Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener("url", ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, [userId]);

  // On app launch / foreground, check whether the DriftMonitor extension
  // already drained the balance to zero while Drift was closed. If so, sync
  // the JS state down to 0 so the UI matches what iOS has enforced.
  useEffect(() => {
    // Wait until we know the user — consumeDepletedFlag() clears the native
    // flag on read, so if we ran before userId loaded we'd consume it without
    // being able to sync balanceSeconds:0 to the server, and the stale server
    // balance would resurrect on the next launch.
    if (!userId) return;
    // Register iOS Background App Refresh so iOS can wake us opportunistically
    // to reconcile the balance even between foregrounds (complements the
    // DeviceActivityMonitor extension; see backgroundRefresh.js).
    registerBackgroundRefresh().catch(() => {});
    // Ask for notification permission (once) and (re)schedule the daily
    // earn/streak reminder.
    requestNotificationPermission().then((ok) => { if (ok) scheduleDailyReminder(); }).catch(() => {});
    // On launch / each foreground, first flush any balance write that failed
    // while offline so the server can't resurrect a stale balance.
    flushPendingStats(userId).catch(() => {});
    retireOldFeatures().catch(() => {});
    reconcileMonitoring();
    const sync = async () => {
      reconcileMonitoring();
      const depleted = await consumeDepletedFlag();
      if (!depleted) return;
      secRef.current = 0;
      setSecLeft(0);
      await AsyncStorage.multiRemove(["drift_last_armed_seconds", "drift_last_armed_balance"]).catch(() => {});
      setLastArmedSeconds(-1);
      setCredits(c => {
        const nc = { ...c, balance: 0, balanceSec: 0,
          spent: Math.min(c.earned, c.spent + (c.balance || 0)) };
        persist({ credits: nc });
        return nc;
      });
      // Mirror the depletion to the server so the boot restore doesn't bring
      // the balance back from a stale balanceSeconds on the next launch.
      syncProfileStats(userId, { balanceSeconds: 0 }).catch(() => {});
      // The extension drained us to zero while away — tell the user.
      notifyOutOfTime();
    };
    sync();
    const sub = AppState.addEventListener("change", n => { if (n === "active") sync(); });
    return () => sub.remove();
  }, [userId, reconcileMonitoring]);

  // Keep the Apple Screen Time shield in sync with balance.
  // balance == 0 → shield ON (blocked apps shielded)
  // balance > 0  → shield OFF (user has earned time to spend)
  //
  // Critically: we ONLY re-arm the iOS DeviceActivity timer when balance
  // increases (user just earned). Just opening the app shouldn't restart
  // iOS's cumulative usage counter — that would let users "reset" their
  // remaining time by reopening Drift.
  const shieldStateRef = useRef(null);       // "on" | "off" | null
  // null = not yet loaded; number = last value we armed iOS with; -1 = no current arming.
  const [lastArmedSeconds, setLastArmedSeconds] = useState(null);
  useEffect(() => {
    AsyncStorage.getItem("drift_last_armed_seconds").then(v => {
      const val = v != null ? Number(v) : -1;
      setLastArmedSeconds(val);
    });
  }, []);

  useEffect(() => {
    // The personal balance→shield mapping never runs for family accounts in
    // Phase 1 (parents are never blocked; child enforcement comes later).
    if (appMode !== "personal") return;
    // Blocked hours lock unconditionally, whatever the balance is.
    // The daily loop is the same: locked until the day is planned, and while a
    // task is running. Wait for it to load, or a leftover balance would open
    // the apps for a moment on every launch.
    if (loopEnabled && userId && (!loop.ready || !pact.ready)) return;
    if (blockedHoursActive || loop.locked) {
      (async () => {
        try {
          await stopBalanceMonitoring();
          await applyBlocking([]);
          if (lastArmedSeconds !== -1) {
            await AsyncStorage.multiRemove(["drift_last_armed_seconds", "drift_last_armed_balance"]);
            setLastArmedSeconds(-1);
          }
          shieldStateRef.current = "on";
        } catch {}
      })();
      return;
    }
    if (lastArmedSeconds === null) return; // waiting for AsyncStorage

    const desired = credits.balance > 0 ? "off" : "on";
    const prevState = shieldStateRef.current;

    (async () => {
      try {
        if (desired === "on") {
          if (prevState !== "on") {
            await stopBalanceMonitoring();
            await applyBlocking([]);
            if (lastArmedSeconds !== -1) {
              await AsyncStorage.multiRemove(["drift_last_armed_seconds", "drift_last_armed_balance"]);
              setLastArmedSeconds(-1);
            }
          }
        } else {
          if (prevState !== "off") await clearBlocking();

          // (Re)arm iOS only when balance went UP — never on launch with the
          // same balance we previously armed for, because iOS already has a
          // monitor running and re-arming would reset its cumulative counter.
          const seconds = typeof credits.balanceSec === "number"
            ? credits.balanceSec
            : credits.balance * 60;
          const currentSeconds = Math.max(60, Math.floor(seconds));
          const shouldArm = lastArmedSeconds === -1 || currentSeconds !== lastArmedSeconds;
          if (shouldArm) {
            if (nativeArmFailedSecondsRef.current === currentSeconds) return;
            // Pass exact seconds so iOS's threshold matches the displayed
            // balance — passing minutes rounds the threshold up.
            let res = await startBalanceMonitoring(seconds);
            if (res?.started === false && !/unavailable/i.test(res.reason || "")) {
              res = await startBalanceMonitoring(seconds);
            }
            if (res?.started === false) {
              nativeArmFailedSecondsRef.current = currentSeconds;
            } else {
              nativeArmFailedSecondsRef.current = null;
              await AsyncStorage.setItem("drift_last_armed_seconds", String(currentSeconds));
              await AsyncStorage.removeItem("drift_last_armed_balance");
              setLastArmedSeconds(currentSeconds);
            }
          }
        }
        shieldStateRef.current = desired;
      } catch {}
    })();
  }, [appMode, credits.balance, credits.balanceSec, blockedHoursActive, lastArmedSeconds, loopEnabled, userId, loop.ready, pact.ready, loop.locked]);

  // Refresh Screen Time auth status when Profile opens
  useEffect(() => {
    if (tab !== "profile") return;
    (async () => { setScreenTimeStatus(await getScreenTimeAuthStatus()); })();
  }, [tab]);

  // Refetch username whenever Profile opens so it's never blank
  useEffect(() => {
    if (tab !== "profile" || !userId) return;
    (async () => {
      try {
        const { data: prof } = await cached(`drift_profile_${userId}`, 30_000, () =>
          supabase
            .from("profiles").select("username").eq("id", userId).maybeSingle()
        );
        if (prof?.username) {
          setUserName(prof.username);
          AsyncStorage.setItem("drift_username", prof.username);
          // OAuth-created accounts may have a placeholder username from the
          // DB trigger ("drifter" + random). Prompt them to pick a real one.
          if (/^drifter[a-z0-9]{6,}$/i.test(prof.username)) {
            setShowUsernameSetup(true);
          }
        } else if (!myUsername) {
          const storedUsername = await AsyncStorage.getItem("drift_username");
          if (storedUsername) setUserName(storedUsername);
        }
      } catch {}
    })();
  }, [tab, userId]);

  const toggleDark = () => {
    setDarkMode(d => {
      const next = !d;
      AsyncStorage.setItem("drift_dark_mode", next ? "1" : "0");
      // Mirror into the App Group so the shield matches the in-app theme.
      setAppearance(next).catch(() => {});
      return next;
    });
  };

  // Mandatory-update gate: compare the installed version to the remote minimum
  // (app_config.min_ios_version). If older, block the app behind ForceUpdateModal.
  // Re-checks on foreground so a user who updates the requirement mid-session is
  // caught. Fails open (never blocks) if the config can't be read.
  useEffect(() => {
    const check = async () => {
      if (updateOverrideRef.current) return;
      try {
        const current = Constants.expoConfig?.version || Constants.manifest?.version;

        // 1) AUTOMATIC: any newer version live on the App Store is mandatory —
        //    the moment we ship an update, older installs get blocked until they
        //    update. Only in real production iOS builds (skip Expo Go / dev so
        //    it doesn't nag us while developing).
        const isExpoGo = Constants.appOwnership === "expo";
        if (Platform.OS === "ios" && !__DEV__ && !isExpoGo) {
          // The App Store lookup MUST use the real native bundle id. This is a
          // bare/prebuilt project, so the signed app is `com.sanghani.drift`
          // (see ios/*.xcodeproj) — not app.json's historical `com.drift.app`.
          // A wrong id makes iTunes return nothing → force-update never fires.
          const bundleId = Constants.expoConfig?.ios?.bundleIdentifier
            || Constants.manifest?.ios?.bundleIdentifier || "com.sanghani.drift";
          const store = await fetchAppStoreLatest(bundleId);
          if (store?.version && isVersionOutdated(current, store.version)) {
            setUpdateStoreUrl(store.url || null);
            setForceUpdate(true);
            return;
          }
        }

        // 2) MANUAL override via app_config.min_ios_version — force a specific
        //    minimum (e.g. an emergency hotfix) even beyond the App Store check.
        const cfg = await getAppConfig();
        if (cfg.min_ios_version && isVersionOutdated(current, cfg.min_ios_version)) {
          setUpdateStoreUrl(cfg.ios_store_url || null);
          setForceUpdate(true);
          return;
        }

        // 3) MANUAL, BY BUILD — the only gate that can catch a same-version
        //    build. Checks 1 and 2 compare MARKETING versions only, and every
        //    submission under one release shares one (builds 118-123 are all
        //    "1.1.7"), so `isVersionOutdated("1.1.7", "1.1.7")` is false and
        //    nobody on an older build of the CURRENT release is ever caught.
        //    Apple's lookup API cannot close this: it returns `version` and has
        //    no build-number field, so check 1 is structurally incapable of it.
        //
        //    The build number is NOT in app.json — it lives only in Xcode's
        //    CURRENT_PROJECT_VERSION — so it has to be read off the native
        //    binary. expo-constants dropped nativeBuildVersion in SDK 54+;
        //    expo-application is the supported reader.
        //
        //    SCOPED ON PURPOSE. min_ios_build applies only while the installed
        //    marketing version equals min_ios_build_version. Without that pin, a
        //    stale `min_ios_build = 124` would brick the whole 1.1.8 line the
        //    moment its build numbering started below 124 — the same class of
        //    lockout as the app.json-behind-App-Store incident, and this modal
        //    still has no dismiss. Fails open on a missing, unpinned or
        //    unparseable value.
        const minBuild = parseInt(cfg.min_ios_build, 10);
        const installedBuild = parseInt(Application.nativeBuildVersion, 10);
        if (
          Platform.OS === "ios" && !__DEV__ && !isExpoGo &&
          Number.isFinite(minBuild) && Number.isFinite(installedBuild) &&
          cfg.min_ios_build_version && cfg.min_ios_build_version === current &&
          installedBuild < minBuild
        ) {
          setUpdateStoreUrl(cfg.ios_store_url || null);
          setForceUpdate(true);
        }
      } catch {}
    };
    (async () => {
      // The override is stored as the version it was granted on, so it dies the
      // moment the app is actually updated. Otherwise one tap would silently
      // disable the update gate on that install forever — including for a
      // security fix we genuinely need to force.
      try {
        const current = Constants.expoConfig?.version || Constants.manifest?.version;
        const skipFor = await AsyncStorage.getItem("drift_dev_skip_update");
        if (skipFor && skipFor === current) updateOverrideRef.current = true;
        else if (skipFor) await AsyncStorage.removeItem("drift_dev_skip_update");
      } catch {}
      check();
    })();
    const sub = AppState.addEventListener("change", s => { if (s === "active") check(); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data: { session } } = await safeGetSession();
        const uid = session?.user?.id ?? null;
        const cachedVerified = !!(session?.user?.email_confirmed_at || session?.user?.phone_confirmed_at || session?.user?.confirmed_at);
        if (uid && !cachedVerified) {
          // OAuth users (Google, Apple) are always verified — they authenticated
          // with the provider. Only check email verification for email/password
          // signups. The cached session often lacks confirmed_at on cold start;
          // signing out on that false negative is the #1 cause of unwanted logouts.
          const provider = session?.user?.app_metadata?.provider;
          const isOAuth = provider && provider !== "email";
          if (!isOAuth) {
            let serverUnverified = false;
            try {
              const { data: u, error } = await supabase.auth.getUser();
              if (!error && u?.user) {
                serverUnverified = !(u.user.email_confirmed_at || u.user.phone_confirmed_at || u.user.confirmed_at);
              }
            } catch {}
            if (serverUnverified) {
              markSignOutRequested();
              await supabase.auth.signOut().catch(() => {});
              setUserId(null);
              setUserEmail("");
              setUserName("");
              const hasOnboarded = await AsyncStorage.getItem("drift_onboarded");
              setSignInOnly(hasOnboarded === "1");
              setOnboarding(true);
              return;
            }
          }
        }
        setUserId(uid);
        setUserEmail(session?.user?.email ?? "");
        if (uid) {
          identify(uid);
          startAnalytics();
          track("app_opened");
          registerForPushNotifications().catch(() => {});
        }
        let bootAcctType = "personal";
        if (uid) {
          try {
            const { data: prof, error: pErr } = await cached(`drift_profile_${uid}`, 30_000, () =>
              supabase
                .from("profiles").select("username, account_type").eq("id", uid).maybeSingle()
            );
            if (pErr) console.warn("profile fetch:", pErr.message);
            if (prof?.account_type) bootAcctType = prof.account_type;
            if (bootAcctType === "child") disableAnalytics();
            if (prof?.username) {
              setUserName(prof.username);
              AsyncStorage.setItem("drift_username", prof.username);
            } else {
              const cached = await AsyncStorage.getItem("drift_username");
              if (cached) setUserName(cached);
            }
          } catch (e) { console.warn("profile fetch err:", e?.message); }
        }
        if (!uid) {
          // Returning users who completed onboarding once just see sign-in
          const hasOnboarded = await AsyncStorage.getItem("drift_onboarded");
          setSignInOnly(hasOnboarded === "1");
          setOnboarding(true);
          return;
        }
        setAppMode(bootAcctType);
        // Parent (management) and child accounts render their own shells and
        // manage their own data. Children still need their balance restored so
        // the Screen-Time shield reflects any time their parent has granted.
        if (bootAcctType !== "personal") {
          if (bootAcctType === "child") {
            try {
              const stats = await fetchProfileStats(uid);
              if (stats.balanceSeconds > 0) {
                setCredits({
                  balance: Math.ceil(stats.balanceSeconds / 60),
                  balanceSec: stats.balanceSeconds,
                  earned: Math.ceil(stats.balanceSeconds / 60),
                  spent: 0,
                });
                secRef.current = stats.balanceSeconds;
                setSecLeft(stats.balanceSeconds);
              }
            } catch (e) { console.warn("child balance restore:", e?.message); }
          }
          setScreen("app");
          return;
        }
        // ── Server-authoritative state: tasks come from Supabase ──
        // Boot order: show cached state instantly, then refresh from server.
        let remoteTasksApplied = false;
        let cachedTasks = [];
        // Deleted-task tombstone — never resurrect a locally-deleted task.
        const deletedIds = await loadDeletedIds(uid);
        try {
          cachedTasks = (await cache.loadTasks(uid)).filter(t => !deletedIds.has(t.id));
          // Collapse duplicates for the instant paint too, so the user never
          // sees the repeated rows flash before the remote sync tidies them.
          const cachedToday = collapseDuplicateTasks(cachedTasks.filter(t => isTodayTask(t))).kept;
          if (cachedToday.length) setTasks(cachedToday);
        } catch {}
        try {
          const remote = await fetchTasks(uid);
          if (remote) {
            // Re-attach client-only fields the server doesn't store (see above).
            const remoteHydrated = rehydrateClientFields(remote, cachedTasks);
            // Only show tasks from today (matches the existing "today's work" model)
            const today = remoteHydrated.filter(t => isTodayTask(t) && !deletedIds.has(t.id));

            // Merge in any local-only tasks (created while offline and not yet synced).
            // We identify local-only tasks by ID not appearing in the remote set.
            const remoteIds = new Set(remoteHydrated.map(t => t.id));
            const localOnly = (cachedTasks.length ? cachedTasks : await cache.loadTasks(uid).catch(() => []))?.filter(
              t => !remoteIds.has(t.id) && isTodayTask(t)
            ) || [];
            // Collapse leftover duplicates from the old bug; tombstone extras.
            const { kept: merged, removedIds: dupeIds } = collapseDuplicateTasks([...today, ...localOnly]);

            setTasks(merged);
            cache.saveTasks(uid, mergeTaskRecords(cachedTasks, remoteHydrated, localOnly)
              .filter(t => !dupeIds.includes(t.id)));
            dupeIds.forEach(dupId => {
              addDeletedId(uid, dupId).catch(() => {});
              softDeleteTask(uid, dupId).catch(() => {});
            });
            remoteTasksApplied = true;
            // Build history from completed tasks across all dates
            // remoteHydrated, not remote: the raw rows have no recurringTemplateId
      // (it's a client-only field), and history is one of the inputs to the
      // recurring dedup check — raw rows there make completed recurring tasks
      // invisible to it, so they get materialized a second time.
      const allDone = remoteHydrated.filter(t => t.done);
            setTaskHistory(prev => mergeCompletedTasks(prev, allDone));

            // Retry-sync any local-only tasks now that we're online
            for (const lt of localOnly) {
              try {
                const saved = await insertTask(uid, lt);
                // See the matching branch in hydrateTasksFromServer: the index
                // rejected this as an already-materialized occurrence.
                if (saved?.duplicate) {
                  setTasks(prev => prev.filter(t => t.id !== lt.id));
                  addDeletedId(uid, lt.id).catch(() => {});
                  continue;
                }
                if (saved?.id && saved.id !== lt.id) {
                  setTasks(prev => prev.map(t => t.id === lt.id ? { ...t, id: saved.id } : t));
                  cache.saveTasks(uid, mergeTaskRecords(cachedTasks, remoteHydrated, localOnly.map(t => t.id === lt.id ? { ...t, id: saved.id } : t)));
                }
              } catch (e) {
                console.warn("retry insertTask:", e?.message);
              }
            }
          }
        } catch (e) { console.warn("fetchTasks at boot:", e?.message); }

        let remoteStatsApplied = false;
        try {
          const stats = await fetchProfileStats(uid);
          // Same guard as the sign-in path above: never let a cached server
          // balance resurrect time the launch drain already spent.
          if (stats.balanceSeconds > 0 && !launchDrainAppliedRef.current) {
            const restoredCredits = {
              balance: Math.ceil(stats.balanceSeconds / 60),
              balanceSec: stats.balanceSeconds,
              earned: Math.ceil(stats.balanceSeconds / 60),
              spent: 0,
            };
            setCredits(restoredCredits);
            secRef.current = stats.balanceSeconds;
            setSecLeft(stats.balanceSeconds);
            remoteStatsApplied = true;
          }
        } catch (e) { console.warn("fetchProfileStats at boot:", e?.message); }

        const d = await storage.get("drift_v4");
        if (d?.value) {
          const p = JSON.parse(d.value);
          const savedTasks = p.tasks || [];
          const savedHistory = p.taskHistory || [];
          const completedFromSavedTasks = savedTasks
            .filter(t => t.done)
            .map(t => ({ ...t, completedAt: t.completedAt || p.date || todayKey() }));
          const history = mergeCompletedTasks(savedHistory, completedFromSavedTasks);
          setTaskHistory(prev => mergeCompletedTasks(prev, history));
          if (p.date !== todayKey()) {
            const resetCredits = { balance: 0, balanceSec: 0, earned: 0, spent: 0 };
            setCredits(resetCredits);
            secRef.current = 0;
            setSecLeft(0);
            AsyncStorage.multiRemove(["drift_last_armed_seconds", "drift_last_armed_balance"]).catch(() => {});
            syncProfileStats(uid, { balanceSeconds: 0 }).catch(() => {});
            // Also drop any queued balance so a stale pre-reset value can't be
            // flushed back onto the server and resurrected next launch.
            clearPendingBalance(uid).catch(() => {});
            if (!remoteTasksApplied) {
              setTasks(savedTasks.filter(t => isTodayTask(t) && !deletedIds.has(t.id)));
              persist({ tasks: savedTasks, taskHistory: history, credits: resetCredits });
            }
          } else {
            const rawSc = p.credits || { balance: 0, earned: 0, spent: 0 };
            // Floor all credit fields at zero — historical bug + challenge
            // penalty could leave negatives in storage. We never want debt.
            const sc = {
              ...rawSc,
              balance:    Math.max(0, rawSc.balance    || 0),
              balanceSec: Math.max(0, rawSc.balanceSec || 0),
              earned:     Math.max(0, rawSc.earned     || 0),
              spent:      Math.max(0, rawSc.spent      || 0),
            };
            if (!remoteTasksApplied) setTasks(savedTasks.filter(t => isTodayTask(t) && !deletedIds.has(t.id)));
            if (!remoteStatsApplied) setCredits(sc);
            // Prefer the saved sub-minute precision so closing the app doesn't
            // round you back up to the nearest minute.
            const initSec = typeof sc.balanceSec === "number"
              ? sc.balanceSec
              : (sc.balance || 0) * 60;
            if (!remoteStatsApplied) {
              secRef.current = initSec;
              setSecLeft(initSec);
            }
          }
        }
        // Before the app shows, so the opening leads straight into the tour.
        if (await whatsNewDue(session.user)) setTour("update");
        setScreen("app");
      } catch { setScreen("app"); }
    })();
  }, []);

  // Keep refs current every render so persist() never writes stale data.
  tasksRef.current       = tasks;
  taskHistoryRef.current = taskHistory;
  creditsRef.current     = credits;
  userIdRef.current      = userId;
  appModeRef.current     = appMode;

  useEffect(() => {
    updateSharedBalance(secLeft).catch(() => {});
  }, [secLeft]);

  // ── CHILD: apply parent grants live ──────────────────────────
  // A child's balance only changes when a parent approves a task (server-side
  // increment). Subscribe to the child's own profile row and re-pull the
  // authoritative balance whenever it changes, so granted time appears without
  // a relaunch.
  const applyChildBalance = useCallback(async () => {
    if (appModeRef.current !== "child" || !userIdRef.current) return;
    try {
      // Read the authoritative balance directly (bypass fetchProfileStats' 20s
      // cache) so a fresh parent grant is reflected immediately.
      const { data } = await supabase
        .from("profiles").select("balance_seconds").eq("id", userIdRef.current).maybeSingle();
      const sec = Math.max(0, Number(data?.balance_seconds || 0));
      secRef.current = sec;
      setSecLeft(sec);
      setCredits({ balance: Math.ceil(sec / 60), balanceSec: sec, earned: Math.ceil(sec / 60), spent: 0 });
    } catch (e) { console.warn("applyChildBalance:", e?.message); }
  }, []);

  useEffect(() => {
    if (appMode !== "child" || !userId) return;
    const ch = supabase
      .channel(`child_profile:${userId}`)
      .on("postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${userId}` },
        () => { applyChildBalance(); })
      .subscribe();
    // Also pull once on mount / foreground.
    applyChildBalance();
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") applyChildBalance(); });
    return () => { supabase.removeChannel(ch); sub.remove(); };
  }, [appMode, userId, applyChildBalance]);

  // ── CHILD: track the blocking mode (categories vs custom-picked apps) ──
  // 'custom' means the parent picked specific apps on this device via the native
  // picker; the shield below then blocks those instead of whole categories.
  useEffect(() => {
    if (appMode !== "child" || !userId) return;
    let cancelled = false;
    const loadPolicy = async () => {
      try {
        const { data } = await supabase
          .from("family_members").select("app_policy")
          .eq("user_id", userId).is("removed_at", null).maybeSingle();
        if (!cancelled) setChildBlockMode(data?.app_policy?.mode === "custom" ? "custom" : "categories");
      } catch {}
    };
    loadPolicy();
    const ch = supabase
      .channel(`child_policy:${userId}`)
      .on("postgres_changes",
        { event: "*", schema: "public", table: "family_members", filter: `user_id=eq.${userId}` },
        loadPolicy)
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, [appMode, userId]);

  // ── CHILD: enforce the shield ─────────────────────────────────
  // Personal accounts run the richer shield effect above; a child uses a
  // simpler mapping: time left → apps open, out of time → block. In
  // 'categories' mode we block standard app categories (freeTier); in 'custom'
  // mode we block the specific apps a parent picked on this device via the
  // native FamilyActivityPicker. Guarded by a composite key so it re-applies
  // when the mode changes, but not on every drain tick.
  const childShieldRef = useRef(null);
  useEffect(() => {
    if (appMode !== "child") return;
    if (!isNativeBlockingAvailable()) return;
    const desired = secLeft > 0 ? "off" : "on";
    const key = `${desired}:${childBlockMode}`;
    if (childShieldRef.current === key) return;
    childShieldRef.current = key;
    (async () => {
      try {
        if (desired === "off") {
          await clearBlocking().catch(() => {});
          await startBalanceMonitoring(Math.max(60, secLeft)).catch(() => {});
        } else {
          await stopBalanceMonitoring().catch(() => {});
          // custom → block the parent-picked apps; categories → block whole
          // categories (freeTier path).
          await applyBlocking([], { freeTier: childBlockMode !== "custom" }).catch(() => {});
        }
      } catch {}
    })();
  }, [appMode, secLeft, childBlockMode]);

  const persist = async upd => {
    try {
      await storage.set("drift_v4", JSON.stringify({
        tasks:       upd.tasks       ?? tasksRef.current,
        taskHistory: upd.taskHistory ?? taskHistoryRef.current,
        credits:     upd.credits     ?? creditsRef.current,
        date:        todayKey(),
      }));
    } catch {}
  };

  const unlockAndArmBalance = useCallback(async (seconds) => {
    // Family shells don't run the personal shield/arming in Phase 1.
    if (appModeRef.current !== "personal") return;
    const currentSeconds = Math.max(0, Math.floor(seconds || 0));
    if (currentSeconds <= 0) {
      await stopBalanceMonitoring().catch(() => {});
      await applyBlocking([]).catch(() => {});
      shieldStateRef.current = "on";
      await AsyncStorage.multiRemove(["drift_last_armed_seconds", "drift_last_armed_balance"]).catch(() => {});
      setLastArmedSeconds(-1);
      return;
    }
    // Something else is holding the shield up. The time is banked, and the
    // shield effect opens the apps when that lock lifts.
    if (hardLockRef.current || loopLockedRef.current) return;

    await clearBlocking().catch(() => {});
    shieldStateRef.current = "off";
    // Balance is positive again — re-arm the "time's up" notice so the NEXT
    // depletion notifies once (and clear any stale banner from the last one).
    resetTimeNotices();
    const armedSeconds = Math.max(60, currentSeconds);
    let res = await startBalanceMonitoring(armedSeconds);
    if (res?.started === false && !/unavailable/i.test(res.reason || "")) {
      res = await startBalanceMonitoring(armedSeconds);
    }
    if (res?.started === false) {
      nativeArmFailedSecondsRef.current = armedSeconds;
    } else {
      nativeArmFailedSecondsRef.current = null;
      await AsyncStorage.setItem("drift_last_armed_seconds", String(armedSeconds)).catch(() => {});
      await AsyncStorage.removeItem("drift_last_armed_balance").catch(() => {});
      setLastArmedSeconds(armedSeconds);
    }
  }, []);

  // A proven task. It pays no screen time by itself: its minutes go to the
  // bank, and claimScreenTime turns the bank into time. `fallback` covers a
  // task that left today's list at midnight while it was being worked on.
  const completeTask = (id, fallback) => {
    const found = tasks.find(t => t.id === id) || fallback;
    if (!found || found.done) return;
    const completedTask = { ...found, credits: 0, done: true, completedAt: new Date().toISOString(), completedDate: todayKey() };
    const nt = tasks.map(t => t.id === id ? completedTask : t);
    const nh = mergeCompletedTasks(taskHistory, completedTask);
    setTasks(nt); setTaskHistory(nh);
    // The claim that follows reads this before the next render.
    taskHistoryRef.current = nh; tasksRef.current = nt;
    persist({ tasks: nt, taskHistory: nh });
    track("task_completed", { minutes: found.minutes });
    if (!userId) return;
    completeTaskRow(userId, id).catch(e => console.warn("completeTaskRow:", e?.message));
    // Tasks saved by an older version carry an estimated value.
    if (found.credits) updateTaskCredits(userId, id, { credits: 0, xp: found.xp }).catch(() => {});
    cacheFullTasks(userId, nt);
  };

  // ── Daily loop actions ───────────────────────────────────────
  // Same tasks as the last day that had any, offered on the plan card.
  useEffect(() => {
    if (!loop.needsPlan || !userId) { setRepeatable([]); return; }
    let cancelled = false;
    cache.loadTasks(userId)
      .then(all => { if (!cancelled) setRepeatable(repeatableTasks(all, tasks, todayKey())); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [loop.needsPlan, userId, tasks]);

  const repeatLastPlan = () => {
    const createdAt = new Date().toISOString();
    const added = repeatable.map(r => ({
      id: makeUuid(), title: r.title, cat: r.cat, minutes: r.minutes, done: false,
      credits: 0, xp: 0,
      aiCheck: true, aiValued: false, aiPending: false, aiReasoning: "",
      task_date: todayKey(), createdAt,
    }));
    const nt = [...tasks, ...added];
    setTasks(nt); persist({ tasks: nt });
    track("plan_repeated", { count: added.length });
    if (!userId) return;
    cacheFullTasks(userId, nt);
    added.forEach(t => insertTask(userId, t).catch(e => console.warn("insertTask:", e?.message)));
  };

  const addScreenTime = (newSec, { reason, refId } = {}) => {
    const c = creditsRef.current;
    const added = Math.ceil((newSec - secRef.current) / 60);
    const next = { ...c, balance: Math.ceil(newSec / 60), balanceSec: newSec, earned: (c.earned || 0) + added };
    applyBalanceSeconds(newSec, next);
    if (added > 0) { setBurst(n => n + 1); notifyHaptic(true); }
    if (userId) appendLedgerEntry(userId, { delta: added, reason, refId, balanceAfter: next.balance }).catch(() => {});
  };

  const confirmPlan = async () => {
    if (planBusy || tasks.length < PLAN_MIN_TASKS) return;
    setPlanBusy(true);
    const already = userId ? await planGrantedOnServer(userId) : false;
    loop.markPlanned();
    if (already) Alert.alert(tr("Day planned"), tr("You already unlocked today's {{minutes}} minutes.", { minutes: PLAN_GRANT_MINUTES }));
    else addScreenTime(balanceAfterPlan(secRef.current), { reason: PLAN_LEDGER_REASON });
    track("day_planned", { tasks: tasks.length });
    setPlanBusy(false);
  };

  const openTask = (t) => {
    if (loop.needsPlan) {
      Alert.alert(tr("Plan your day"), tr("Add at least {{count}} tasks to unlock {{minutes}} minutes.", { count: PLAN_MIN_TASKS, minutes: PLAN_GRANT_MINUTES }));
    } else if (loop.day.proofs[t.id]) setProofTask(t);
    else setStartTask(t);
  };

  const beginTask = (mode) => {
    const task = startTask;
    setStartTask(null);
    track("task_started", { mode, minutes: task.minutes });
    loop.begin(task, mode);
  };

  // Stable: the session screens settle through closures from their first render.
  const { finish: loopFinish, setPhase: loopSetPhase } = loop;
  const taskRunning  = useCallback(() => loopSetPhase("running"), [loopSetPhase]);
  const taskFinished = useCallback((minutes) => {
    const task = loopFinish(minutes);
    if (task) setProofTask(task);
  }, [loopFinish]);

  const taskProven = () => {
    const task = proofTask;
    const minutes = loop.day.proofs[task.id]?.minutes || task.minutes;
    setProofTask(null);
    completeTask(task.id, task);
    logWork(task.id, minutes).catch(() => {});
    loop.proven(task.id);
    pact.proven();
    // Filmed it? Offer to post it, then the reward. One sheet at a time.
    getRecording(task.id).catch(() => null).then((recording) => (recording ? setPostable({ task, recording, minutes }) : offerReward()));
  };

  // In a pact the time comes at the end of it, so there's nothing to claim yet.
  const offerReward = () => { if (!pact.heldRef.current && !pact.notice) setRewardOpen(true); };

  const claimScreenTime = (minutes) => {
    if (!loop.claim(minutes)) return;
    setRewardOpen(false);
    // Recorded on the latest finished task, so "earned today" (here, in stats
    // and on friends' plants) keeps adding up from tasks as it always has.
    const today = todayKey();
    const last = taskHistoryRef.current
      .filter(t => t.completedDate === today)
      .reduce((a, t) => (!a || t.completedAt > a.completedAt ? t : a), null);
    addScreenTime(secRef.current + minutes * 60, { reason: "task_complete", refId: last?.id });
    track("screen_time_claimed", { minutes });
    // Apple (5.6.3) wants review prompts after engagement, not onboarding.
    if (readyForReview(taskHistoryRef.current)) setTimeout(askForReviewIfDue, 2500);
    if (!last) return;
    const total = (last.credits || 0) + minutes;
    const bump = list => list.map(t => t.id === last.id ? { ...t, credits: total } : t);
    const nt = bump(tasksRef.current), nh = bump(taskHistoryRef.current);
    setTasks(nt); setTaskHistory(nh);
    persist({ tasks: nt, taskHistory: nh });
    if (!userId) return;
    cacheFullTasks(userId, nt);
    updateTaskCredits(userId, last.id, { credits: total, xp: last.xp }).catch(() => {});
    const earned = nh.filter(t => t.completedDate === today).reduce((sum, t) => sum + (t.credits || 0), 0);
    syncScreenTime(userId, earned).catch(() => {});
  };

  // Lock-screen countdown while a task runs, including after a relaunch. Not for
  // a recording: its clock stops when you leave the app, so this would be wrong.
  const runningTask = loop.session?.phase === "running" && loop.session.mode !== "record" ? loop.session : null;
  useEffect(() => {
    if (!runningTask) return;
    const left = Math.round((runningTask.startedAt + runningTask.task.minutes * 60_000 - Date.now()) / 1000);
    if (left < 60) return;
    startDriftInLiveActivity(
      runningTask.task.title, left, tr("Apps locked"),
    ).catch(() => {});
    return () => { endDriftInLiveActivity().catch(() => {}); };
  }, [runningTask?.task.id, runningTask?.startedAt]);

  const tryOpenAddTask = useCallback(() => setOverlay("add"), []);

  // Today's spend: hydrate from the ledger, re-read on foreground (the drain
  // tick can't run while the app is backgrounded, but reconcile-on-resume
  // credits the elapsed time, so the figure moves without a tick), and flush to
  // the server on the way out so friends see a current number.
  useEffect(() => {
    if (!userId || appMode !== "personal") return;
    let cancelled = false;

    const hydrate = () => {
      getTodaySpentSeconds(userId)
        .then(sec => {
          if (cancelled) return;
          spentSecRef.current = sec;
          setSpentToday(Math.floor(sec / 60));
        })
        .catch(() => {});
    };

    hydrate();
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") hydrate();
      else flushSpend(userId).catch(() => {});
    });

    // Day rollover: the ledger keys by local day, so at midnight today's total
    // must drop to zero without waiting for a relaunch.
    let day = todayKey();
    const id = setInterval(() => {
      if (todayKey() !== day) { day = todayKey(); hydrate(); }
    }, 60_000);

    return () => {
      cancelled = true;
      clearInterval(id);
      try { sub.remove(); } catch {}
      flushSpend(userId).catch(() => {});
    };
  }, [userId, appMode]);

  // Straight to Apple's picker, no in-app middleman screen.
  const openBlockedAppsPicker = useCallback(async () => {
    setFirstTimeBlockedApps(false);
    const { opened, reason } = await openNativeAppPicker();
    if (opened) return;
    if (reason === "denied") {
      Alert.alert(tr("Screen Time access needed"),
        tr("Enable Drift in Settings > Screen Time so Drift can block apps."));
    } else if (reason === "unavailable") {
      Alert.alert(tr("Not available"),
        tr("Apple Screen Time blocking requires a custom build of Drift."));
    }
  }, []);

  const addTask = (t) => {
    track("task_created", { minutes: t.minutes });
    const nt = [...tasks, t];
    setTasks(nt); persist({ tasks: nt });
    if (userId) {
      removeDeletedId(userId, t.id).catch(() => {});
      // Sync to Supabase. If offline, the local cache + persisted state still
      // shows the task, and the next foreground will re-sync via fetchTasks.
      insertTask(userId, t).catch(e => {
        console.warn("insertTask sync failed (will retry on next fetch):", e?.message);
      });
      cacheFullTasks(userId, nt);
    }
  };

  // SOFT delete only — Supabase row stays for audit / recovery.
  const deleteTask = id => {
    const target = tasks.find(t => t.id === id);
    if (!target) return;
    loop.forget(id);
    const nt = tasks.filter(t => t.id !== id);
    setTasks(nt);
    persist({ tasks: nt });
    if (userId) {
      addDeletedId(userId, id).catch(() => {});
      softDeleteTask(userId, id).catch(e => console.warn("softDeleteTask:", e?.message));
      cache.loadTasks(userId)
        .then(all => cache.saveTasks(userId, (all || []).filter(t => t.id !== id)))
        .catch(() => cache.saveTasks(userId, nt));
    }
  };

  const applyBalanceSeconds = useCallback((newSec, nextCredits) => {
    secRef.current = newSec;
    setSecLeft(newSec);
    setCredits(nextCredits);
    startTick(newSec);
    unlockAndArmBalance(newSec);
    persist({ credits: nextCredits });
    if (userId) {
      syncProfileStats(userId, { balanceSeconds: newSec }).catch(() => {});
    }
  }, [userId, unlockAndArmBalance]);

  const signOut = async ({ accountDeleted = false } = {}) => {
    setTab("today");
    setPostable(null);
    clearPostCache();
    // Dev/test addresses are throwaway: signing out deletes the account so the
    // same address can sign up again as a brand-new user. Server-side this is
    // just delete-account, which only ever acts on the caller's own account,
    // so this check being client-side can't touch anyone else.
    let devReset = false;
    if (!accountDeleted) {
      try {
        const { data } = await supabase.auth.getSession();
        devReset = isDevResetEmail(data?.session?.user?.email);
        if (devReset) {
          const { error } = await supabase.functions.invoke("delete-account", {});
          if (error) { devReset = false; console.warn("dev reset: delete-account failed", error.message); }
        }
      } catch { devReset = false; }
    }
    markSignOutRequested();
    try { await supabase.auth.signOut(); } catch {}
    try { await stopBalanceMonitoring(); } catch {}
    try { await clearBlocking(); } catch {}
    try { await cancelAllNotifications(); } catch {}
    stopTick();
    setUserId(null);
    setUserEmail("");
    setUserName("");
    setAppMode("personal"); // next account on this device starts fresh
    // A queued first run must not fire for the next account.
    setPendingFirstRun(false);
    // Clear ALL user-scoped local state so the next account on this device
    // starts with a clean slate (no preview-toggle bleed, no stale balance, etc.).
    await AsyncStorage.multiRemove([
      "drift_username",
      "drift_v4",
      "drift_blocked_apps",
      "drift_last_armed_seconds",
      "drift_last_armed_balance",
      "drift_last_alive",
    ]).catch(() => {});
    launchDrainRanRef.current = false;
    // Drop the in-memory spend ledger. It caches under the previous uid, so
    // without this the next account on this device inherits their day's total.
    // The stored per-user blob is left alone — signing back in should restore
    // your own history, not start it over.
    resetSpendCache();
    spentSecRef.current = 0;
    setSpentToday(0);
    setTasks([]);
    setTaskHistory([]);
    setCredits({ balance: 0, earned: 0, spent: 0 });
    setBlockedHours([]);
    setBlockedHoursActive(false);
    secRef.current = 0;
    setSecLeft(0);
    if (devReset) {
      // Next sign-up on this device should get the full new-user experience.
      await AsyncStorage.multiRemove(["drift_onboarded"]).catch(() => {});
      setSignInOnly(false);
      setOnboarding(true);
      return;
    }
    // Drop them straight into the sign-in screen
    setSignInOnly(true);
    setOnboarding(true);
  };

  const deleteAccount = async () => {
    try {
      // Sign in with Apple users confirm once more so the server can revoke
      // their Apple token (App Store 5.1.1(v)). Cancelling the sheet cancels
      // the deletion; any other failure still deletes — the data matters more.
      const { data: { user: me } = {} } = await supabase.auth.getUser();
      const apple = await getAppleRevocationCode(me);
      if (apple.cancelled) return;
      const { error } = await supabase.functions.invoke("delete-account", {
        body: apple.code ? { apple_authorization_code: apple.code } : {},
      });
      if (error) throw error;
      if (me?.id) await clearRecordings(me.id).catch(() => {});
      await signOut({ accountDeleted: true });
      Alert.alert(tr("Account deleted"), tr("Your account has been successfully deleted."));
    } catch (e) {
      Alert.alert(tr("Could not delete account"), e?.message || tr("Please try again later."));
      throw e;
    }
  };

  // Gate on fonts FIRST so onboarding (welcome / account-type / auth) always
  // renders in the real Drift typefaces, never a system-font fallback flash.
  if (!fontsLoaded || !introDone) return <BootSplash />;

  // Mandatory-update gate — blocks the ENTIRE app (onboarding, personal, parent,
  // child) with no way past it but updating. Placed before every other screen.
  if (forceUpdate) return (
    <View style={{ flex: 1, backgroundColor: getTheme(darkMode).paper.warm }}>
      <ForceUpdateModal
        visible={true}
        storeUrl={updateStoreUrl}
        dark={darkMode}
        onOverride={() => {
          updateOverrideRef.current = true;
          const current = Constants.expoConfig?.version || Constants.manifest?.version;
          if (current) AsyncStorage.setItem("drift_dev_skip_update", current).catch(() => {});
          setForceUpdate(false);
        }}
      />
    </View>
  );

  if (onboarding) return (
    <OnboardingScreen
      signInOnly={signInOnly}
      onComplete={({ user, answers }) => completeAuthenticatedUser(user, answers)}
    />
  );

  if (screen === "loading") return <BootSplash />;

  // Children are entitled through their parent, so they render before the
  // paywall and never see it.
  if (appMode === "child") return (
    <ChildShell
      userId={userId} username={myUsername} secLeft={secLeft}
      dark={darkMode} onToggleTheme={toggleDark}
      onSignOut={signOut} onDeleteAccount={deleteAccount}
    />
  );

  // ── The paywall (Family) ─────────────────────────────────────
  // Parent accounts only; personal accounts are free. Family is subscribe-to-start: onboarding, then sign-up, then
  // this. Rendered as a full screen rather than a modal because a parent
  // without a subscription has nothing behind it to go back to.
  //
  // Ordering matters, and it is not obvious: this sits AFTER the child shell
  // (a child is entitled through their parent and must never see a paywall) but
  // BEFORE the parent shell (the parent is the account that pays). It also sits
  // after the loading screen, so a slow RevenueCat call doesn't flash a paywall
  // at an existing subscriber.
  //
  // This gate FAILS CLOSED, and that is the whole point. It used to read
  // `&& !subLoading` — so any state where entitlement couldn't be determined
  // rendered the full app. `loading` was only ever cleared inside
  // checkEntitlement(), which an unguarded ensureConfigured() throw skipped
  // entirely, so on any build without the RevenueCat native module linked the
  // flag stayed true forever and NOBODY saw the paywall. On a paid-only app,
  // "we don't know yet" must never mean "here, have everything".
  //
  // The paying-user protection that `subLoading` was reaching for now lives in
  // useSubscription: a user previously confirmed as Pro is already inside
  // proAccess via the cached answer, so they never reach this branch and never
  // see a paywall flash on a flaky connection.
  if (userId && !proAccess && appMode === "parent") {
    // Undecided. Hold on the boot splash — never the app. useSubscription
    // guarantees this resolves within RESOLVE_TIMEOUT_MS.
    if (!subResolved) return <BootSplash />;
    return (
      <>
        <PaywallScreen
          dark={darkMode}
          // Parents open on Family, personal accounts on Pro. Children never get
          // here — they render in ChildShell above, entitled through their parent.
          accountType={appMode}
          offerings={subOfferings}
          onPurchase={subPurchase}
          onRestore={subRestore}
          onSignOut={signOut}
          onRedeemCode={() => setRedeemOnPaywall(true)}
          // Apple grants one trial per subscription group per Apple ID. Without
          // this the screen promised a trial to people who had already used
          // theirs and would be charged on the spot.
          introEligible={subIntroEligible}
        />
        <RedeemCodeModal
          visible={redeemOnPaywall}
          dark={darkMode}
          onClose={() => setRedeemOnPaywall(false)}
          // subRefresh re-reads both Pro sources. Without it the grant lands in
          // the database and the user stays staring at the paywall, because
          // proAccess is what decides this branch and nothing has told it to
          // look again.
          onRedeemed={subRefresh}
        />
      </>
    );
  }

  // Family accounts render their own shells instead of the personal app.
  // NOTE: this sits BELOW the paywall deliberately. The parent is the account
  // that pays — rendering ParentShell first would walk the one person who owes
  // us money straight past the paywall.
  if (appMode === "parent") return (
    <ParentShell
      userId={userId} userEmail={userEmail} username={myUsername}
      dark={darkMode} onToggleTheme={toggleDark}
      onSignOut={signOut} onDeleteAccount={deleteAccount}
    />
  );

  const activeTheme = getTheme(darkMode);
  const { ink: th_ink, paper: th_paper, earn: th_earn } = activeTheme;
  const appsHeld = blockedHoursActive || loop.locked;
  const displaySecLeft = appsHeld ? 0 : secLeft;
  // Nothing else is up, so a sheet can open by itself.
  const free = !tour && !pendingFirstRun && !overlay && !startTask && !loop.session && !proofTask && !postable && !rewardOpen && !showBlockedApps && !showUsernameSetup && !pactWith;
  const displayCredits = blockedHoursActive ? { ...credits, balance: 0, balanceSec: 0 } : credits;

  return (
    <ThemeContext.Provider value={{ dark: darkMode, theme: activeTheme }}>
    <TouchTracker style={{
      flex: 1,
      backgroundColor: th_paper.warm,
    }}>
      <Reanimated.View style={[{ flex: 1, paddingTop: Math.max(Constants.statusBarHeight || 0, 59) }, arrival.world]}>
      <Sky
        arrive={arrive}
        dark={darkMode} still={tab !== "today" || !!tour || !!loop.session}
        mood={loop.needsPlan ? "locked" : displaySecLeft > 0 ? "open" : "empty"}
        level={displaySecLeft / 3600}
      />
      <StatusBar barStyle={darkMode ? "light-content" : "dark-content"} />

        <Reanimated.View style={[{
          flexDirection: "row", alignItems: "center",
          paddingHorizontal: 24, paddingTop: 10, paddingBottom: 12, minHeight: 56,
        }, arrival.header]}>
          <Text style={{
            fontFamily: FF.mark,
            fontSize: 21,
            color: th_ink.deep,
            letterSpacing: -0.5,
            flex: 1,
          }}>
            {tr("DRIFT")}
          </Text>

          {/* Time left. Today shows it full size, so the pill is for the other tabs. */}
          {tab !== "today" && <View style={{
            flexDirection: "row", alignItems: "center", gap: 6,
            backgroundColor: blockedHoursActive
              ? "rgba(224,80,80,0.10)"
              : displaySecLeft > 0
                ? (displaySecLeft < 120 ? "rgba(224,80,80,0.10)" : th_earn.sageLo)
                : th_paper.card,
            borderRadius: 22,
            paddingVertical: 7,
            paddingHorizontal: 12,
            marginRight: 10,
            borderWidth: 1,
            borderColor: th_ink.hairline,
          }}>
            <Svg width={13} height={13} viewBox="0 0 24 24" fill="none">
              <SvgCircle cx="12" cy="12" r="9"
                stroke={blockedHoursActive ? "#C0392B" : displaySecLeft > 0 ? (displaySecLeft < 120 ? "#C0392B" : th_earn.sage) : th_ink.mid}
                strokeWidth={1.8} />
              <Path d="M12 7v5l3 2"
                stroke={blockedHoursActive ? "#C0392B" : displaySecLeft > 0 ? (displaySecLeft < 120 ? "#C0392B" : th_earn.sage) : th_ink.mid}
                strokeWidth={1.8} strokeLinecap="round" />
            </Svg>
            <Text style={{
              fontFamily: FF.bodyMed, fontSize: 12,
              color: blockedHoursActive ? "#C0392B"
                : displaySecLeft > 0 ? (displaySecLeft < 120 ? "#C0392B" : th_earn.sage)
                : th_ink.mid,
            }}>
              {blockedHoursActive ? "blocked" : loop.locked ? tr("locked") : displaySecLeft !== 0 ? fmtSecLeft(displaySecLeft) : tr("no time")}
            </Text>
          </View>}

          {/* Theme toggle — moon/sun with a satisfying spin on toggle */}
          <ThemeToggleButton darkMode={darkMode} onToggle={toggleDark} color={th_ink.deep} />
        </Reanimated.View>

      {/* Both tabs stay mounted; the row slides, following the finger on a swipe. */}
      <View
        style={{ flex: 1, overflow: tour ? "visible" : "hidden", backgroundColor: "transparent" }}
        {...tabSwipe.panHandlers}
      >
        <Animated.View style={{
          flexDirection: "row",
          width: TAB_W * TABS.length,
          height: "100%",
          transform: [{ translateX: slideX }],
        }}>
          <View style={{ width: TAB_W, height: "100%" }}>
            <TodayView
              key={todayRun}
              arrival={arrival}
              outside={!!tour}
              tasks={tasks}
              credits={displayCredits}
              onOpenTask={openTask}
              plan={loop.needsPlan ? { repeatCount: repeatable.length, onRepeat: repeatLastPlan, onConfirm: confirmPlan, busy: planBusy } : null}
              proofs={loop.day.proofs}
              bankMinutes={loop.needsPlan || pact.held ? 0 : loop.day.bankMinutes}
              pact={pact.pact}
              held={pact.held}
              onOpenPact={() => (pact.pact.invited ? setPactLater(null) : confirmLeave(pact.pact, async () => { const why = await pact.leave(pact.pact.id); if (why && why !== "gone") pactProblem(why, pact.pact.them); }))}
              onOpenReward={() => setRewardOpen(true)}
              onDelete={deleteTask}
              onAdd={tryOpenAddTask}
              burst={burst}
              scrollRef={todayScrollRef}
              onSwipeLockChange={setChildSwipeLockedNow}
              dark={darkMode}
              secLeft={pact.held && !loop.needsPlan ? secLeft : displaySecLeft}
            />
          </View>
          <View style={[{ width: TAB_W, height: "100%" }, PANE_SHEET]}>
            <FriendsScreen userId={userId} username={myUsername} visible={tab === "friends"} onSwipeLockChange={setChildSwipeLockedNow} onPact={pact.pact ? null : setPactWith} dark={darkMode} />
          </View>
          <View style={[{ width: TAB_W, height: "100%" }, PANE_SHEET]}>
            <ProfileScreen
              userId={userId}
              userEmail={userEmail}
              username={myUsername}
              visible={tab === "profile"}
              dark={darkMode}
              subscribed={subEntitled}
              screenTimeStatus={screenTimeStatus}
              blockedHours={blockedHours}
              onProfileChange={(profile) => {
                if (!profile?.username) return;
                setUserName(profile.username);
                AsyncStorage.setItem("drift_username", profile.username);
              }}
              onRequestScreenTime={async () => {
                const next = await requestScreenTimeAuth();
                setScreenTimeStatus(next);
                if (next !== "approved") {
                  Alert.alert(tr("Screen Time"), tr("Status: {{next}}. Open Settings -> Screen Time to grant access.", { next }));
                }
              }}
              onOpenBlockedApps={openBlockedAppsPicker}
              onOpenBlockedHours={() => setShowBlockedHours(true)}
              onReplayTour={() => setTour("first")}
              onPreviewUpdateTour={__DEV__ ? () => setTour("update") : null}
              onSwipeLockChange={setChildSwipeLockedNow}
              onSignOut={signOut}
              onDeleteAccount={deleteAccount}
            />
          </View>
        </Animated.View>
      </View>

      {/* ── Floating tab island — icons with labels stacked beneath ── */}
      <Reanimated.View style={[{
        paddingHorizontal: 16, paddingTop: 4, pointerEvents: "box-none",
        paddingBottom: Platform.OS === "ios" ? 28 : 12, // clears the home indicator
      }, arrival.dock]}>
        <TabBar tab={tab} onTab={setTab} dark={darkMode} />
      </Reanimated.View>
      </Reanimated.View>

      {/* Add task overlay */}
      {overlay && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 200 }]}>
          {overlay === "add" && (
            <AddTaskOverlay onSave={addTask} onClose={() => setOverlay(null)} />
          )}
        </View>
      )}


      {/* ── Daily loop: choose how, do it, prove it, claim ── */}
      <StartTaskSheet task={startTask} onPick={beginTask} onClose={() => setStartTask(null)} dark={darkMode} />
      <TaskSessionScreen
        session={loop.session}
        userId={userId}
        onFallback={() => loop.begin(loop.session.task, "away")}
        onRunning={taskRunning}
        onFinish={taskFinished}
        onCancel={loop.drop}
        dark={darkMode}
      />
      <AICheckModal
        visible={!!proofTask}
        task={proofTask}
        onVerified={taskProven}
        onCancel={() => setProofTask(null)}
        dark={darkMode}
      />
      {!!postable && (
        <PostSheet
          userId={userId} recording={postable.recording} title={postable.task.title} minutes={postable.minutes}
          onClose={() => { setPostable(null); offerReward(); }}
          dark={darkMode}
        />
      )}
      {rewardOpen && (
        <RewardSheet
          bankMinutes={loop.day.bankMinutes}
          onClaim={claimScreenTime}
          onClose={() => setRewardOpen(false)}
          dark={darkMode}
        />
      )}

      {!!pactWith && (
        <PactSheet
          mode="start" me={{ username: myUsername }} them={pactWith}
          onGo={async () => { const why = await pact.start(pactWith.id); setPactWith(null); if (why) pactProblem(why, pactWith); else setTab("today"); }}
          onClose={() => setPactWith(null)}
          dark={darkMode}
        />
      )}
      {free && !!pact.notice && <PactOverSheet notice={pact.notice} locked={appsHeld} onClose={() => { pact.clearNotice(); if (!loop.needsPlan && loop.day.bankMinutes >= REWARDS[0].costs) setRewardOpen(true); }} dark={darkMode} />}
      {free && !pact.notice && !!pact.pact?.invited && pactLater !== pact.pact.id && (
        <PactSheet
          key={pact.pact.id} mode="answer" me={pact.pact.me} them={pact.pact.them}
          onGo={async () => { const why = await pact.answer(pact.pact.id, true); if (why && why !== "gone") pactProblem(why, pact.pact.them); }}
          onNo={() => pact.answer(pact.pact.id, false)}
          onClose={() => setPactLater(pact.pact.id)}
          dark={darkMode}
        />
      )}

      {/* Blocking can land a little after the balance hits zero; saying so once
          heads off "it didn't block instantly". */}
      {displaySecLeft > 0 && tab === "today" && free && !pact.pact && !pact.notice && (
        <Tip tip={timingTip} dark={darkMode} title={tr("Timing is approximate")} rows={[
          { Icon: ClockIcon, text: tr("iOS checks blocked apps about every 15 minutes, so they can lock or unlock a little late. That's normal.") },
        ]} />
      )}

      {/* Blocked apps modal (onboarding + ongoing management) */}
      <BlockedAppsModal
        visible={showBlockedApps}
        firstTime={firstTimeBlockedApps}
        dark={darkMode}
        onClose={() => {
          const wasFirstTime = firstTimeBlockedApps;
          setShowBlockedApps(false);
          setFirstTimeBlockedApps(false);
          if (wasFirstTime) setTour("first");
        }}
      />

      {/* First-run tutorial. The review prompt is NOT tied to this: Apple (5.6.3)
          rejected asking for a rating during onboarding. See claimScreenTime(). */}
      {!!tour && (
        <TutorialOverlay
          key={tour}
          kind={tour}
          arrive={arrive}
          dark={darkMode}
          // The tour hides the app here; Today is what waits behind its door.
          onCovered={() => { setTab("today"); setTodayRun(n => n + 1); }}
          onDone={() => {
            if (tour === "update") markWhatsNewSeen(userId);
            setTour(null);
          }}
        />
      )}

      {/* Review prompt — shown once, after the user has completed enough
          tasks to have actually experienced the app's value. */}
      <Modal visible={showReviewPrompt} animationType="slide" onRequestClose={() => setShowReviewPrompt(false)}>
        <ReviewPromptScreen dark={darkMode} onDone={() => setShowReviewPrompt(false)} />
      </Modal>

      <BlockedHoursModal
        visible={showBlockedHours}
        rules={blockedHours}
        dark={darkMode}
        onClose={() => setShowBlockedHours(false)}
        onSave={(rules) => {
          setBlockedHours(rules);
          if (userId) AsyncStorage.setItem(`drift_blocked_hours_${userId}`, JSON.stringify(rules)).catch(() => {});
        }}
      />
      {/* First-time username setup for OAuth users */}
      <UsernameSetupModal
        visible={showUsernameSetup}
        userId={userId}
        dark={darkMode}
        onDone={(u) => {
          setUserName(u);
          AsyncStorage.setItem("drift_username", u);
          setShowUsernameSetup(false);
        }}
      />
    </TouchTracker>
    </ThemeContext.Provider>
  );
}

