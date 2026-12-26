/**
 * Friends.jsx
 * The top of the Friends tab: your friends over the hills, in the app's own sky (the tab
 * is see-through up here), new requests, and the sheets to add or look at someone.
 */
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View,
} from "react-native";
import Reanimated, {
  Easing, FadeInDown, FadeOutLeft, LinearTransition, interpolate, useAnimatedStyle, useSharedValue, withDelay, withTiming,
} from "react-native-reanimated";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from "react-native-svg";
import { supabase, getFriendsWithScreenTime } from "./supabase";
import { cached, invalidateCache, rateLimited } from "./apiGuards";
import { contactsAvailable, findContactsOnDrift, inviteContacts } from "./contacts";
import { notifyFriendRequest } from "./notifications";
import { blockUser, requestFriend } from "./posts";
import { CheckIcon, ShareIcon, UsersIcon } from "./Icons";
import { FF, FIRE, getTheme } from "./theme";
import { Press, rise } from "./Motion";
import { tr } from "./i18n";

const TINTS = ["#2450F0", "#0E9F6E", "#C63BE0", "#12A5C8", "#E0457B", "#7A5CFF"];
const tintFor = (name = "") => TINTS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];
const cleanUsername = (raw) => (raw || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);

export function Avatar({ name = "?", uri, size = 62 }) {
  const box = { width: size, height: size, borderRadius: size / 2 };
  return uri && !uri.startsWith("data:image/")
    ? <Image source={{ uri }} style={box} />
    : (
      <View style={[box, { backgroundColor: tintFor(name), alignItems: "center", justifyContent: "center" }]}>
        <Text allowFontScaling={false} style={{ fontFamily: FF.display, fontSize: size * 0.36, color: "#FFFFFF" }}>{name.slice(0, 2).toUpperCase()}</Text>
      </View>
    );
}

export function confirmBlock({ id, username }, onDone) {
  Alert.alert(tr("Block @{{username}}?", { username }), tr("You won't be friends, and they can't send you requests."), [
    { text: tr("Cancel"), style: "cancel" },
    { text: tr("Block"), style: "destructive", onPress: async () => ((await blockUser(id)) ? onDone() : Alert.alert(tr("Something went wrong"), tr("Please try again."))) },
  ]);
}

export function Sheet({ visible, onClose, dark, children }) {
  const { paper } = getTheme(dark);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: "flex-end" }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(7,11,42,0.6)" }]} onPress={onClose} accessibilityLabel={tr("Close")} />
        <Reanimated.View entering={FadeInDown.duration(240).easing(Easing.out(Easing.cubic))} style={{
          backgroundColor: paper.warm, borderTopLeftRadius: 38, borderTopRightRadius: 38,
          paddingHorizontal: 24, paddingTop: 28, paddingBottom: Platform.OS === "ios" ? 40 : 24,
        }}>
          {children}
        </Reanimated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function RowButton({ Icon, label, onPress, dark, busy }) {
  const { ink, paper, earn } = getTheme(dark);
  return (
    <Press onPress={onPress} disabled={busy} style={{ flexDirection: "row", alignItems: "center", gap: 13, height: 58, borderRadius: 29, paddingHorizontal: 20, backgroundColor: paper.card, marginTop: 10 }}>
      {busy ? <ActivityIndicator color={earn.deep} /> : <Icon size={20} color={earn.deep} strokeWidth={2.2} />}
      <Text style={{ fontFamily: FF.bodyMed, fontSize: 16, color: ink.deep }}>{label}</Text>
    </Press>
  );
}

function AddFriend({ userId, username, onAdded, dark }) {
  const { ink, paper, earn } = getTheme(dark);
  const onDeep = dark ? "#0A1230" : "#FFFFFF";
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(null); // { text, bad }
  const [matches, setMatches] = useState(null);
  const [asked, setAsked] = useState({});

  /** Resolves to true once the request exists. */
  const request = (id) => rateLimited(`friend_request_${userId}`, { limit: 20, windowMs: 60_000 }, () => requestFriend(userId, id));

  const add = async (e) => {
    // Return can fire before the last letter reaches state, so read the field.
    const u = cleanUsername(e?.nativeEvent?.text ?? name);
    if (!u || busy) return;
    setBusy("name"); setNote(null);
    try {
      // Exact match only: a wildcard search would let anyone list usernames.
      const { data: p, error } = await rateLimited(`friend_lookup_${userId}`, { limit: 30, windowMs: 60_000 }, () =>
        cached(`profile_lookup_${u}`, 30_000, () => supabase.from("profiles").select("id, username").ilike("username", u).maybeSingle()));
      if (error) throw error;
      if (!p) return setNote({ bad: true, text: tr("@{{username}} doesn't have a Drift account.", { username: u }) });
      if (p.id === userId) return setNote({ bad: true, text: tr("You can't add yourself.") });
      // They may have asked first; then this is a yes.
      const { data: theirs } = await supabase.from("friendships").select("id")
        .eq("user_id", p.id).eq("friend_id", userId).eq("status", "pending").maybeSingle();
      if (theirs) {
        const { error: e } = await supabase.from("friendships").update({ status: "accepted" }).eq("id", theirs.id);
        if (e) throw e;
      } else await request(p.id);
      setName("");
      setNote({ text: theirs ? tr("You and @{{username}} are now friends", { username: p.username }) : tr("Friend request sent to @{{username}}", { username: p.username }) });
      onAdded();
    } catch (e) {
      setNote({ bad: true, text: tr("Please try again.") });
    } finally { setBusy(""); }
  };

  const fromContacts = async () => {
    setBusy("contacts"); setNote(null);
    const r = await findContactsOnDrift();
    setBusy("");
    if (r.denied) return setNote({ bad: true, text: tr("Allow contacts for Drift in Settings to find friends.") });
    if (r.error) return setNote({ bad: true, text: tr("Please try again.") });
    const found = r.matches.filter((m) => m.id !== userId);
    setMatches(found);
    if (!found.length) setNote({ text: tr("None of your contacts are on Drift yet.") });
  };

  const askMatch = async (m) => {
    setAsked((a) => ({ ...a, [m.id]: true }));
    try { await request(m.id); onAdded(); } catch (e) {
      setAsked((a) => ({ ...a, [m.id]: false }));
      setNote({ bad: true, text: tr("Please try again.") });
    }
  };

  return (
    <>
      <Text style={{ fontFamily: FF.display, fontSize: 30, letterSpacing: -0.8, color: ink.deep, marginBottom: 16 }}>{tr("Add a friend")}</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <TextInput
          value={name} onChangeText={(v) => { setName(v); setNote(null); }} placeholder={tr("@username")} placeholderTextColor={ink.mid}
          autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={add} maxLength={30} selectionColor={FIRE.main}
          style={{ flex: 1, height: 58, borderRadius: 29, paddingHorizontal: 22, backgroundColor: paper.card, fontFamily: FF.bodyMed, fontSize: 17, color: ink.deep }}
        />
        <Press onPress={add} disabled={!name.trim() || !!busy} haptic="Medium" style={{ height: 58, borderRadius: 29, paddingHorizontal: 24, alignItems: "center", justifyContent: "center", backgroundColor: name.trim() ? earn.deep : paper.sand }}>
          {busy === "name" ? <ActivityIndicator color={onDeep} /> : <Text style={{ fontFamily: FF.display, fontSize: 16, color: name.trim() ? onDeep : ink.mid }}>{tr("Send")}</Text>}
        </Press>
      </View>
      {!!note && <Text style={{ fontFamily: FF.body, fontSize: 14.5, lineHeight: 20, color: note.bad ? getTheme(dark).danger.fg : ink.deep, marginTop: 12, marginLeft: 8 }}>{note.text}</Text>}
      {matches?.length > 0 && (
        <ScrollView style={{ maxHeight: 210, marginTop: 14 }} keyboardShouldPersistTaps="handled">
          {matches.map((m) => (
            <View key={m.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 7 }}>
              <Avatar name={m.username} uri={m.avatar_url} size={42} />
              <Text style={{ flex: 1, fontFamily: FF.bodyMed, fontSize: 16, color: ink.deep }} numberOfLines={1}>@{m.username}</Text>
              <Press onPress={() => askMatch(m)} disabled={asked[m.id]} style={{ height: 40, borderRadius: 20, paddingHorizontal: 18, justifyContent: "center", backgroundColor: asked[m.id] ? paper.sand : earn.deep }}>
                <Text style={{ fontFamily: FF.bodyBold, fontSize: 14, color: asked[m.id] ? ink.mid : onDeep }}>{asked[m.id] ? tr("Sent") : tr("Add")}</Text>
              </Press>
            </View>
          ))}
        </ScrollView>
      )}
      <View style={{ height: 8 }} />
      {contactsAvailable() && <RowButton Icon={UsersIcon} label={tr("Find friends from contacts")} onPress={fromContacts} busy={busy === "contacts"} dark={dark} />}
      {!!username && (
        <RowButton Icon={ShareIcon} label={tr("Share my link")} dark={dark} onPress={() => {
          const link = `drift://add-friend/${username}`;
          Share.share({ message: tr("Add me on Drift: {{link}}", { link }) }).catch(() => {});
        }} />
      )}
      <RowButton Icon={ShareIcon} label={tr("Invite someone new")} onPress={inviteContacts} dark={dark} />
    </>
  );
}

const FACE = 68;
const RISE = 66; // how much higher an hour of earned time lifts you

/** The hills under your friends. The nearest one is the page itself. */
const Ridge = memo(function Ridge({ dark }) {
  const c = dark ? ["#1C5468", "#174A58"] : ["#A8D8B9", "#5DB887"];
  return (
    <Svg pointerEvents="none" width="100%" height={104} viewBox="0 0 400 104" preserveAspectRatio="none" style={{ position: "absolute", bottom: 0 }}>
      <Path d="M0 40 C 60 6, 112 12, 172 36 S 304 54, 400 12 L400 104 L0 104 Z" fill={c[0]} fillOpacity={dark ? 0.7 : 0.8} />
      <Path d="M0 68 C 70 36, 142 42, 212 60 S 342 62, 400 40 L400 104 L0 104 Z" fill={c[1]} fillOpacity={0.9} />
      <Path d="M0 92 C 96 104, 176 62, 264 78 S 368 98, 400 84 L400 105 L0 105 Z" fill={getTheme(dark).paper.warm} />
    </Svg>
  );
});

const Halo = memo(() => (
  <Svg width={FACE * 1.9} height={FACE * 1.9} style={{ position: "absolute", left: -FACE * 0.45, top: -FACE * 0.45 }}>
    <Defs><RadialGradient id="halo" cx="0.5" cy="0.5" r="0.5"><Stop offset="0.5" stopColor={FIRE.hot} stopOpacity="0.9" /><Stop offset="1" stopColor={FIRE.hot} stopOpacity="0" /></RadialGradient></Defs>
    <Circle cx={FACE * 0.95} cy={FACE * 0.95} r={FACE * 0.95} fill="url(#halo)" />
  </Svg>
));

/** A friend is a small sun: the more they've earned today, the higher they are. */
const Afloat = memo(function Afloat({ friend: f, i, visible, onPress, dark }) {
  const { ink } = getTheme(dark);
  const minutes = f.minutes || 0;
  const y = useSharedValue(RISE + 40);
  const shown = useRef(false);
  useEffect(() => {
    if (!visible && !shown.current) return;
    const wait = shown.current ? 0 : Math.min(i, 6) * 70;
    shown.current = true;
    y.value = withDelay(wait, withTiming(RISE * (1 - Math.min(1, minutes / 60)), { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [visible, minutes, i, y]);
  const a = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [RISE, RISE + 40], [1, 0], "clamp"), transform: [{ translateY: y.value }] }));
  return (
    <Reanimated.View style={a}>
      <Press onPress={() => onPress(f)} accessibilityLabel={`${f.username}, ${minutes > 0 ? tr("Earned {{minutes}} minutes today", { minutes }) : tr("Nothing earned yet today")}`} style={{ width: 88, alignItems: "center" }}>
        <View style={{ width: FACE, height: FACE }}>
          {minutes > 0 && <Halo />}
          <View style={{ width: FACE, height: FACE, borderRadius: FACE / 2, alignItems: "center", justifyContent: "center", backgroundColor: minutes > 0 ? FIRE.hot : dark ? "#22305F" : "#FFFFFF" }}>
            <Avatar name={f.username} uri={f.avatar_url} size={FACE - 8} />
          </View>
          {minutes > 0 && (
            <View style={{ position: "absolute", right: -10, top: -6, height: 26, minWidth: 38, borderRadius: 13, paddingHorizontal: 8, alignItems: "center", justifyContent: "center", backgroundColor: "#0E1B3D" }}>
              <Text allowFontScaling={false} style={{ fontFamily: FF.num, fontSize: 11.5, color: FIRE.hot }}>+{minutes}</Text>
            </View>
          )}
        </View>
        {/* Backed, because the sun or moon can be right behind it. */}
        <View style={{ maxWidth: 88, marginTop: 5, borderRadius: 11, paddingHorizontal: 8, paddingVertical: 1, backgroundColor: dark ? "rgba(7,11,31,0.5)" : "rgba(255,255,255,0.6)" }}>
          <Text style={{ fontFamily: FF.bodyBold, fontSize: 14, color: ink.deep }} numberOfLines={1}>{f.username}</Text>
        </View>
      </Press>
    </Reanimated.View>
  );
});

export default function Friends({ userId, username, visible, onSwipeLockChange, onChanged, onPact, refresh, dark }) {
  const { ink, paper, danger } = getTheme(dark);
  const [friends, setFriends] = useState(null);
  const [requests, setRequests] = useState([]);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(null);
  const seen = useRef(null); // request ids already known; null until the first load

  const loadFriends = useCallback(async () => {
    const key = `drift_friends_cache_${userId}`;
    const data = await getFriendsWithScreenTime(userId).catch(() => null);
    if (data) { setFriends(data); AsyncStorage.setItem(key, JSON.stringify(data)).catch(() => {}); }
    else setFriends((f) => f || []);
  }, [userId]);

  const loadRequests = useCallback(async () => {
    const { data, error } = await cached(`friend_reqs_${userId}`, 10_000, () => supabase
      .from("friendships").select("id, user_id, profiles!friendships_user_id_fkey(username, avatar_url)")
      .eq("friend_id", userId).eq("status", "pending"));
    if (error || !data) return;
    // Tell them about requests that arrive now, not the backlog at launch.
    if (seen.current) data.filter((r) => !seen.current.has(r.id)).forEach((r) => notifyFriendRequest(r.profiles?.username));
    seen.current = new Set(data.map((r) => r.id));
    setRequests(data);
  }, [userId]);

  const reload = useCallback(() => {
    invalidateCache(`friend_reqs_${userId}`);
    invalidateCache(`friends_screen_time_${userId}`);
    loadFriends(); loadRequests();
  }, [userId, loadFriends, loadRequests]);

  useEffect(() => {
    if (!userId) return;
    seen.current = null;
    setFriends(null); setRequests([]);
    AsyncStorage.getItem(`drift_friends_cache_${userId}`).then((v) => { if (v) setFriends((f) => f || JSON.parse(v)); }).catch(() => {});
    loadFriends(); loadRequests();
    const ch = supabase.channel(`social:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "friendships" }, reload)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [userId, loadFriends, loadRequests, reload]);

  useEffect(() => { if (refresh) reload(); }, [refresh, reload]);

  // Minutes earned today go stale, so refresh when Profile comes back (cached for 15s).
  useEffect(() => { if (visible && userId) { loadFriends(); loadRequests(); } }, [visible, userId, loadFriends, loadRequests]);

  const accept = async (r) => {
    setRequests((l) => l.filter((x) => x.id !== r.id));
    const { error } = await supabase.from("friendships").update({ status: "accepted" }).eq("id", r.id);
    if (error) Alert.alert(tr("Error"), error.message);
    reload(); onChanged?.();
  };

  const remove = (f) => Alert.alert(tr("Remove @{{username}}?", { username: f.username }), tr("They won't be told."), [
    { text: tr("Cancel"), style: "cancel" },
    {
      text: tr("Remove"), style: "destructive", onPress: async () => {
        setOpen(null);
        setFriends((l) => (l || []).filter((x) => x.id !== f.id));
        const { error } = await supabase.from("friendships")
          .update({ status: "removed", removed_at: new Date().toISOString() })
          .or(`and(user_id.eq.${userId},friend_id.eq.${f.id}),and(user_id.eq.${f.id},friend_id.eq.${userId})`);
        if (error) Alert.alert(tr("Couldn't remove"), error.message);
        reload(); onChanged?.();
      },
    },
  ]);

  const block = (f) => confirmBlock(f, () => { setOpen(null); reload(); onChanged?.(); });

  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 24, paddingTop: 6 }}>
        <Text style={{ flex: 1, fontFamily: FF.display, fontSize: 38, lineHeight: 46, letterSpacing: -1.2, color: ink.deep }} numberOfLines={1} adjustsFontSizeToFit>{tr("Friends")}</Text>
        <Press onPress={() => setAdding(true)} haptic="Medium" accessibilityLabel={tr("Add a friend")} style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: FIRE.main, alignItems: "center", justifyContent: "center" }}>
          <Svg width={23} height={23} viewBox="0 0 16 16"><Path d="M8 2v12M2 8h12" stroke={FIRE.onFire} strokeWidth={2.4} strokeLinecap="round" /></Svg>
        </Press>
      </View>

      <View style={{ height: 254 }}>
        <Ridge dark={dark} />
        {/* The row scrolls sideways, so it holds the tab swipe while touched. */}
        <ScrollView
          horizontal showsHorizontalScrollIndicator={false} style={StyleSheet.absoluteFill} contentContainerStyle={{ gap: 8, paddingHorizontal: 18, paddingTop: 32 }}
          onTouchStart={() => onSwipeLockChange?.(true)} onTouchEnd={() => onSwipeLockChange?.(false)}
          onTouchCancel={() => onSwipeLockChange?.(false)} onScrollEndDrag={() => onSwipeLockChange?.(false)}
        >
          {friends === null && <ActivityIndicator color={ink.deep} style={{ height: 120, marginLeft: 14 }} />}
          {friends?.map((f, i) => <Afloat key={f.id} friend={f} i={i} visible={visible} onPress={setOpen} dark={dark} />)}
          {friends?.length === 0 && (
            <Text style={{ width: 230, marginLeft: 6, marginTop: 6, fontFamily: FF.bodyMed, fontSize: 17, lineHeight: 24, color: ink.deep }}>{tr("Add someone who should put their phone down too.")}</Text>
          )}
        </ScrollView>
      </View>

      <View style={{ backgroundColor: paper.warm }}>
        {requests.map((r) => (
          <Reanimated.View key={r.id} entering={rise(0)} exiting={FadeOutLeft} layout={LinearTransition} style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12, marginHorizontal: 18, padding: 12, borderRadius: 36, backgroundColor: paper.card }}>
            <Avatar name={r.profiles?.username} uri={r.profiles?.avatar_url} size={48} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FF.bodyBold, fontSize: 16.5, color: ink.deep }} numberOfLines={1}>@{r.profiles?.username}</Text>
              <Text style={{ fontFamily: FF.body, fontSize: 14, color: ink.mid }}>{tr("Wants to be friends")}</Text>
            </View>
            <Press onPress={() => accept(r)} haptic="Medium" accessibilityLabel={tr("Accept")} style={{ width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", backgroundColor: FIRE.main }}>
              <CheckIcon size={21} color={FIRE.onFire} strokeWidth={2.8} />
            </Press>
          </Reanimated.View>
        ))}
      </View>

      <Sheet visible={adding} onClose={() => setAdding(false)} dark={dark}>
        <AddFriend userId={userId} username={username} onAdded={reload} dark={dark} />
      </Sheet>
      <Sheet visible={!!open} onClose={() => setOpen(null)} dark={dark}>
        {!!open && (
          <View style={{ alignItems: "center" }}>
            <Avatar name={open.username} uri={open.avatar_url} size={104} />
            <Text style={{ fontFamily: FF.display, fontSize: 28, letterSpacing: -0.6, color: ink.deep, marginTop: 14 }}>@{open.username}</Text>
            <Text style={{ fontFamily: FF.body, fontSize: 16, color: ink.mid, marginTop: 4, marginBottom: 20 }}>
              {open.minutes > 0 ? tr("Earned {{minutes}} minutes today", { minutes: open.minutes }) : tr("Nothing earned yet today")}
            </Text>
            {!!onPact && (
              <Press onPress={() => { setOpen(null); onPact(open); }} haptic="Medium" style={{ height: 60, alignSelf: "stretch", borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: FIRE.main, marginBottom: 12 }}>
                <Text style={{ fontFamily: FF.display, fontSize: 17, color: FIRE.onFire }}>{tr("Make a pact")}</Text>
              </Press>
            )}
            <Press onPress={() => remove(open)} style={{ height: 54, borderRadius: 27, paddingHorizontal: 28, justifyContent: "center", backgroundColor: danger.bg }}>
              <Text style={{ fontFamily: FF.bodyBold, fontSize: 16, color: danger.fg }}>{tr("Remove friend")}</Text>
            </Press>
            <Press onPress={() => block(open)} haptic="Soft" style={{ height: 50, paddingHorizontal: 28, justifyContent: "center", marginTop: 6 }}>
              <Text style={{ fontFamily: FF.bodyMed, fontSize: 16, color: ink.mid }}>{tr("Block")}</Text>
            </Press>
          </View>
        )}
      </Sheet>
    </View>
  );
}
