/**
 * ProfileScreen.jsx
 * The Profile tab: you, your hours, your timelapses, what gets blocked, and settings.
 */
import React, { useEffect, useState } from "react";
import steady from "./steady";
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Reanimated from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { supabase } from "./supabase";
import { FF, FIRE, getTheme } from "./theme";
import { cached, invalidateCache, rateLimited } from "./apiGuards";
import { getBlockedSelectionCount } from "./blockedApps";
import FeedbackModal from "./FeedbackModal";
import { Avatar } from "./Friends";
import { menu } from "./postBits";
import { listBlocked, unblockUser } from "./posts";
import Recordings from "./Recordings";
import { CheckIcon, ClockIcon, LockIcon, PhoneIcon, SparkleIcon } from "./Icons";
import { Press, rise } from "./Motion";
import { tr } from "./i18n";
import LanguagePicker from "./LanguagePicker";
let ImagePicker = null;
let ImageManipulator = null;
try { ImagePicker = require("expo-image-picker"); } catch {}
try { ImageManipulator = require("expo-image-manipulator"); } catch {}

const SUBSCRIPTIONS_URL = "https://apps.apple.com/account/subscriptions";

const normalizeUsername = (raw) =>
  (raw || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);

function validateUsername(raw) {
  const u = normalizeUsername(raw);
  if (u.length < 3) return tr("Username must be at least 3 characters.");
  if (u.length > 20) return tr("Username can be at most 20 characters.");
  if (!/^[a-z0-9_]+$/.test(u)) return tr("Use letters, numbers, and underscores only.");
  return null;
}

async function prepareAvatar(uri) {
  if (ImageManipulator?.manipulateAsync) {
    const out = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 360 } }],
      { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG }
    );
    return out.uri;
  }
  return uri;
}

async function uploadAvatar(userId, sourceUri) {
  return rateLimited(`avatar_upload_${userId}`, { limit: 6, windowMs: 60 * 60_000 }, async () => {
    const optimizedUri = await prepareAvatar(sourceUri);
    const bytes = await fetch(optimizedUri).then(r => r.arrayBuffer());
    const path = `${userId}/avatar-${Date.now()}.jpg`;
    const { error } = await supabase.storage
      .from("avatars")
      .upload(path, bytes, {
        contentType: "image/jpeg",
        cacheControl: "31536000",
        upsert: false,
      });
    if (error) throw error;
    const { data } = supabase.storage.from("avatars").getPublicUrl(path);
    return data.publicUrl;
  });
}

function Pencil({ color, size = 15 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" stroke={color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

const span = (m) => (m < 60 ? `${m}m` : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 60)}h`);

function Stat({ value, label, dark }) {
  const { ink, paper } = getTheme(dark);
  return (
    <View accessible style={{ flex: 1, borderRadius: 30, padding: 18, backgroundColor: paper.card }}>
      <Text adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1} style={{ fontFamily: FF.display, fontSize: 32, letterSpacing: -1, color: ink.deep }}>{value}</Text>
      <Text style={{ fontFamily: FF.bodyMed, fontSize: 14.5, lineHeight: 19, color: ink.mid, marginTop: 2 }}>{label}</Text>
    </View>
  );
}

function Group({ i, title, children, dark }) {
  const { ink, paper } = getTheme(dark);
  return (
    <Reanimated.View entering={rise(i)} style={{ marginTop: 26 }}>
      <Text style={{ fontFamily: FF.display, fontSize: 22, letterSpacing: -0.5, color: ink.deep, marginLeft: 8, marginBottom: 12 }}>{title}</Text>
      <View style={{ backgroundColor: paper.card, borderRadius: 34, paddingVertical: 8, paddingHorizontal: 12 }}>{children}</View>
    </Reanimated.View>
  );
}

function Row({ Icon, color, title, value, onPress, dark }) {
  const { ink } = getTheme(dark);
  return (
    <Press onPress={onPress} to={0.97} style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 62, paddingHorizontal: 6 }}>
      <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: color, alignItems: "center", justifyContent: "center" }}>
        <Icon size={21} color="#FFFFFF" strokeWidth={2.2} />
      </View>
      <Text style={{ flexShrink: 0, maxWidth: "62%", fontFamily: FF.bodyBold, fontSize: 16.5, color: ink.deep }}>{title}</Text>
      <Text style={{ flex: 1, textAlign: "right", fontFamily: FF.body, fontSize: 14.5, color: ink.mid }} numberOfLines={1}>{value}</Text>
      <Text style={{ fontSize: 20, color: ink.faint }}>›</Text>
    </Press>
  );
}

export default steady(function ProfileScreen({
  userId, userEmail, username, visible, dark = false, subscribed, screenTimeStatus, blockedHours = [],
  onProfileChange, onRequestScreenTime, onOpenBlockedApps, onOpenBlockedHours, onReplayTour, onPreviewUpdateTour,
  onSwipeLockChange, onSignOut, onDeleteAccount,
}) {
  const theme = getTheme(dark);
  const { ink, paper, earn, danger } = theme;
  const onDeep = dark ? "#0A1230" : "#FFFFFF";
  const [profile, setProfile] = useState(null);
  const [draftUsername, setDraftUsername] = useState(username || "");
  const [editing, setEditing] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [blockedCount, setBlockedCount] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setProfile(null); // the tab stays mounted when someone else signs in
    cached(`profile_${userId}`, 30_000, () => supabase.from("profiles").select("username, avatar_url").eq("id", userId).maybeSingle())
      .then(({ data }) => {
        if (cancelled || !data) return;
        setProfile(data);
        onProfileChange?.(data);
      }).catch(() => {});
    return () => { cancelled = true; };
  }, [userId]);

  // Server totals, so they survive a new phone. A failed refresh keeps the last ones.
  const [work, setWork] = useState(null);
  useEffect(() => { setWork(null); }, [userId]);
  useEffect(() => {
    if (!visible || !userId) return;
    let on = true;
    supabase.rpc("my_work_stats").maybeSingle().then(({ data }) => { if (on && data) setWork(data); }, () => {});
    return () => { on = false; };
  }, [visible, userId]);

  // The picker is a system sheet, so nothing tells us the count changed.
  const refreshBlocked = () => getBlockedSelectionCount().then(setBlockedCount).catch(() => {});
  useEffect(() => { if (visible) refreshBlocked(); }, [visible]);

  const [blockedPeople, setBlockedPeople] = useState([]);
  const refreshPeople = () => listBlocked().then(setBlockedPeople).catch(() => {});
  useEffect(() => { if (visible && userId) refreshPeople(); }, [visible, userId]);
  const unblock = () => menu(blockedPeople.map((p) => [tr("Unblock @{{username}}", { username: p.username }), () => unblockUser(p.id).then(refreshPeople)]));

  const currentUsername = profile?.username || username || (userEmail?.split("@")[0] || "user");

  const pickAvatar = async () => {
    if (!ImagePicker) {
      Alert.alert(tr("Not available"), tr("Run: npx expo install expo-image-picker"));
      return;
    }
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(tr("Permission denied"), tr("Allow photo access in Settings."));
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.35,
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (res.canceled || !res.assets?.[0]?.uri) return;
    setSavingPhoto(true);
    try {
      const uri = await uploadAvatar(userId, res.assets[0].uri);
      const { data, error } = await rateLimited(`profile_update_${userId}`, { limit: 20, windowMs: 60_000 }, () => supabase
        .from("profiles")
        .update({ avatar_url: uri, updated_at: new Date().toISOString() })
        .eq("id", userId)
        .select("username, avatar_url")
        .single());
      if (error) throw error;
      invalidateCache(`profile_${userId}`);
      setProfile(data);
      onProfileChange?.(data);
    } catch (e) {
      const raw = e?.message || "";
      Alert.alert(
        tr("Photo failed"),
        /avatar_url|schema cache/i.test(raw) ? tr("Profile photos need the avatar_url database column. Run supabase/profile_challenge_updates.sql, then restart the app.") : /bucket|storage|avatars|not found/i.test(raw) ? tr("Profile photo storage is not set up yet. Run supabase/profile_challenge_updates.sql in Supabase, then try again.") : raw || tr("Could not update profile photo.")
      );
    } finally {
      setSavingPhoto(false);
    }
  };

  const saveUsername = async () => {
    const clean = normalizeUsername(draftUsername);
    const err = validateUsername(clean);
    if (err) { Alert.alert(tr("Username"), err); return; }
    if (clean === currentUsername) { setEditing(false); return; }
    setSavingName(true);
    try {
      const { data: taken, error: lookupErr } = await rateLimited(`username_check_${userId}`, { limit: 30, windowMs: 60_000 }, () =>
        cached(`username_available_${clean}`, 30_000, () => supabase
          .from("profiles")
          .select("id")
          .ilike("username", clean)
          .neq("id", userId)
          .maybeSingle())
      );
      if (lookupErr) throw lookupErr;
      if (taken) {
        Alert.alert(tr("Username taken"), tr("Pick another username."));
        return;
      }
      const { data, error } = await rateLimited(`profile_update_${userId}`, { limit: 20, windowMs: 60_000 }, () => supabase
        .from("profiles")
        .update({ username: clean, updated_at: new Date().toISOString() })
        .eq("id", userId)
        .select("username, avatar_url")
        .single());
      if (error) throw error;
      invalidateCache(`profile_${userId}`);
      setProfile(data);
      setDraftUsername(data.username);
      setEditing(false);
      onProfileChange?.(data);
    } catch (e) {
      Alert.alert(tr("Username failed"), /duplicate|unique/i.test(e.message || "") ? tr("That username is taken.") : e.message || tr("Could not update username."));
    } finally {
      setSavingName(false);
    }
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      tr("Delete account?"),
      tr("This deletes your Drift account and signs you out. This cannot be undone."),
      [
        { text: tr("Cancel"), style: "cancel" },
        {
          text: tr("Delete"),
          style: "destructive",
          onPress: () => {
            Alert.alert(
              tr("Are you sure?"),
              subscribed
                ? tr("Your profile, tasks, history, friends and photo are permanently erased. Cancel your Drift Pro subscription separately in iPhone Settings → Apple ID → Subscriptions.")
                : tr("Your profile, tasks, history, friends and photo are permanently erased."),
              [
                { text: tr("Keep account"), style: "cancel" },
                {
                  text: tr("Delete account"),
                  style: "destructive",
                  onPress: async () => {
                    setDeletingAccount(true);
                    try {
                      await onDeleteAccount?.();
                    } finally {
                      setDeletingAccount(false);
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  const hours = blockedHours.filter((r) => r.enabled);
  const hoursText = !hours.length ? tr("Off") : hours.length === 1 ? `${hours[0].start} – ${hours[0].end}` : String(hours.length);
  const link = [s.link, { borderBottomColor: ink.hairline }];
  const linkText = { fontFamily: FF.bodyMed, fontSize: 16, color: ink.deep };
  const chevron = { fontSize: 20, color: ink.faint };
  const Link = ({ label, onPress, last }) => (
    <Press onPress={onPress} to={0.98} style={[link, last && { borderBottomWidth: 0 }]}>
      <Text style={linkText}>{label}</Text><Text style={chevron}>›</Text>
    </Press>
  );

  return (
    <View style={{ flex: 1, backgroundColor: paper.warm }}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 26, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      >
        <Reanimated.View entering={rise(0)} style={{ flexDirection: "row", alignItems: "center", gap: 18, paddingHorizontal: 6, marginBottom: 24 }}>
          <Press onPress={pickAvatar} disabled={savingPhoto} accessibilityLabel={tr("Change photo")}>
            <Avatar name={currentUsername} uri={profile?.avatar_url} size={92} />
            <View style={[s.badge, { backgroundColor: earn.deep, borderColor: paper.warm }]}>
              {savingPhoto ? <ActivityIndicator size="small" color={onDeep} /> : <Pencil color={onDeep} />}
            </View>
          </Press>
          <View style={{ flex: 1 }}>
            {editing ? (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput
                  value={draftUsername} onChangeText={(t) => setDraftUsername(normalizeUsername(t))} autoFocus selectTextOnFocus
                  accessibilityLabel={tr("Username")} autoCapitalize="none" autoCorrect={false} maxLength={20}
                  returnKeyType="done" onSubmitEditing={saveUsername} selectionColor={FIRE.main}
                  style={{ flex: 1, height: 50, borderRadius: 25, paddingHorizontal: 18, backgroundColor: paper.card, fontFamily: FF.bodyBold, fontSize: 17, color: ink.deep }}
                />
                <Press onPress={saveUsername} disabled={savingName} accessibilityLabel={tr("Save")} style={{ width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", backgroundColor: earn.deep }}>
                  {savingName ? <ActivityIndicator color={onDeep} /> : <CheckIcon size={20} color={onDeep} strokeWidth={2.8} />}
                </Press>
              </View>
            ) : (
              <Press onPress={() => { setDraftUsername(currentUsername); setEditing(true); }} to={0.98}
                accessibilityHint={tr("Username")} style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
                <Text adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1} style={{ flexShrink: 1, fontFamily: FF.display, fontSize: 32, letterSpacing: -1, color: ink.deep }}>{currentUsername}</Text>
                <Pencil color={ink.mid} size={17} />
              </Press>
            )}
            <Text style={{ fontFamily: FF.body, fontSize: 14, color: ink.mid, marginTop: 4 }} numberOfLines={1}>{userEmail}</Text>
          </View>
        </Reanimated.View>

        <Reanimated.View entering={rise(1)} style={{ flexDirection: "row", gap: 12, marginBottom: 12 }}>
          <Stat value={work ? span(work.longest_minutes) : "–"} label={tr("Longest session")} dark={dark} />
          <Stat value={work ? span(work.total_minutes) : "–"} label={tr("Lifetime hours")} dark={dark} />
        </Reanimated.View>

        {/* The app can't cancel an Apple subscription, and they'd be paying for nothing. */}
        {subscribed && (
          <Reanimated.View entering={rise(1)} style={{ backgroundColor: "#2450F0", borderRadius: 34, padding: 22, marginBottom: 16 }}>
            <Text style={{ fontFamily: FF.display, fontSize: 24, letterSpacing: -0.6, color: "#FFFFFF" }}>{tr("Thank you for backing Drift")}</Text>
            <Text style={{ fontFamily: FF.body, fontSize: 15.5, lineHeight: 22, color: "#FFFFFF", marginTop: 8, marginBottom: 16 }}>
              {tr("Everything is free now, but Apple keeps charging you until you cancel.")}
            </Text>
            <Press onPress={() => Linking.openURL(SUBSCRIPTIONS_URL)} haptic="Medium" style={{ height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" }}>
              <Text style={{ fontFamily: FF.display, fontSize: 16, color: "#0E1B3D" }}>{tr("Cancel my subscription")}</Text>
            </Press>
          </Reanimated.View>
        )}

        <Reanimated.View entering={rise(1)}>
          <Recordings userId={userId} visible={visible} onSwipeLockChange={onSwipeLockChange} dark={dark} />
        </Reanimated.View>

        <Group i={2} title={tr("Blocking")} dark={dark}>
          {/* Only when something is wrong: "approved" is a row nobody can act on,
              and "unavailable" (simulator, Expo Go) can't be fixed from here. */}
          {screenTimeStatus !== "approved" && screenTimeStatus !== "unavailable" && (
            <Row Icon={PhoneIcon} color="#D33A4B" title={tr("Screen Time access")} value={tr("Off")} onPress={onRequestScreenTime} dark={dark} />
          )}
          <Row Icon={LockIcon} color="#2450F0" title={tr("Blocked apps")} value={String(blockedCount)} dark={dark}
            onPress={async () => { await onOpenBlockedApps(); refreshBlocked(); }} />
          <Row Icon={ClockIcon} color="#51408F" title={tr("Blocked hours")} value={hoursText} onPress={onOpenBlockedHours} dark={dark} />
        </Group>

        <Group i={3} title={tr("Drift")} dark={dark}>
          <Row Icon={SparkleIcon} color="#0E9F6E" title={tr("Replay the tour")} onPress={onReplayTour} dark={dark} />
          {!!onPreviewUpdateTour && <Row Icon={SparkleIcon} color="#55628A" title="Update tour (dev)" onPress={onPreviewUpdateTour} dark={dark} />}
          <View style={{ height: 6 }} />
          <LanguagePicker dark={dark} rowStyle={link} textStyle={linkText} chevronStyle={chevron} />
          <Link label={tr("Send feedback")} onPress={() => setFeedbackOpen(true)} />
          {blockedPeople.length > 0 && <Link label={tr("Blocked people")} onPress={unblock} />}
          <Link label={tr("Privacy policy")} onPress={() => Linking.openURL("https://driftproductivity.com/privacy/")} />
          <Link label={tr("Terms of use")} onPress={() => Linking.openURL("https://driftproductivity.com/terms/")} last />
        </Group>

        <Press
          onPress={() => Alert.alert(tr("Sign out?"), tr("You'll need to sign back in to access your data."), [
            { text: tr("Cancel"), style: "cancel" },
            { text: tr("Sign out"), style: "destructive", onPress: onSignOut },
          ])}
          style={[s.out, { backgroundColor: paper.card, marginTop: 26 }]}
        >
          <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: ink.deep }}>{tr("Sign out")}</Text>
        </Press>
        <Press onPress={confirmDeleteAccount} disabled={deletingAccount} style={s.out}>
          {deletingAccount ? <ActivityIndicator color={danger.fg} /> : <Text style={{ fontFamily: FF.bodyMed, fontSize: 15, color: danger.fg }}>{tr("Delete account")}</Text>}
        </Press>
      </ScrollView>

      <FeedbackModal visible={feedbackOpen} onClose={() => setFeedbackOpen(false)} userId={userId} username={username} dark={dark} />
    </View>
  );
});

const s = StyleSheet.create({
  badge: { position: "absolute", right: -4, bottom: -4, width: 36, height: 36, borderRadius: 18, borderWidth: 4, alignItems: "center", justifyContent: "center" },
  link: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 54, paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  out: { height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center" },
});
