/**
 * Feed.jsx
 * The Friends tab: your friends, and the timelapses they've posted. Also the
 * sheet that posts one of yours. Data: posts.js.
 */
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Keyboard, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import steady from "./steady";
import Friends, { Avatar, confirmBlock } from "./Friends";
import Timelapse from "./Timelapse";
import { Button, Sheet, useTip } from "./Tip";
import { FF, FIRE, getTheme } from "./theme";
import CommentsSheet, { PostActions } from "./Comments";
import { deletePost, likePost, loadFeed, onPosted, postFile, publish, reportPost } from "./posts";
import { Dots, menu, when } from "./postBits";
import { tr } from "./i18n";

const oops = () => Alert.alert(tr("Something went wrong"), tr("Please try again."));

/** Keeps the name readable over a bright room. */
const Shade = memo(() => (
  <Svg pointerEvents="none" width="100%" height={130} style={{ position: "absolute", top: 0, left: 0, right: 0 }}>
    <Defs><LinearGradient id="post-shade" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#070B2A" stopOpacity="0.75" /><Stop offset="1" stopColor="#070B2A" stopOpacity="0" /></LinearGradient></Defs>
    <Rect width="100%" height="100%" fill="url(#post-shade)" />
  </Svg>
));

const Card = memo(function Card({ post, playing, onMenu, onLike, onComments, dark }) {
  const { ink } = getTheme(dark);
  const [still, setStill] = useState(null);
  const [clip, setClip] = useState(null);
  useEffect(() => { let on = true; postFile(post, "jpg").then((u) => on && setStill(u)); return () => { on = false; }; }, [post.id]);
  useEffect(() => {
    if (!playing || !post.has_clip || clip) return;
    let on = true;
    postFile(post, "mp4").then((u) => on && setClip(u));
    return () => { on = false; };
  }, [playing, post.id, clip]);
  const name = post.profiles?.username || "";
  return (
    <View style={{ marginTop: 18 }}>
      <View style={{ aspectRatio: 9 / 16, borderRadius: 34, overflow: "hidden", backgroundColor: "#0A1038" }}>
        <View accessible accessibilityRole="image" accessibilityLabel={post.title} style={StyleSheet.absoluteFill}>
          {!!still && <Image source={{ uri: still }} style={StyleSheet.absoluteFill} />}
          {/* Only the post on screen holds a player. The clip has its title and clock drawn in. */}
          {playing && clip
            ? <Animated.View entering={FadeIn.duration(200)} style={StyleSheet.absoluteFill}><Timelapse recording={{ clip, thumb: still }} style={StyleSheet.absoluteFill} /></Animated.View>
            : <View style={st.titleBar}><Text style={st.title} numberOfLines={2}>{post.title}</Text></View>}
        </View>
        <Shade />
        <View style={st.who}>
          <Avatar name={name} uri={post.profiles?.avatar_url} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FF.bodyBold, fontSize: 16.5, color: "#FFFFFF" }} numberOfLines={1}>{name}</Text>
            <Text style={{ fontFamily: FF.bodyMed, fontSize: 13.5, color: "#FFFFFF" }} numberOfLines={1}>{tr("{{minutes}} minutes", { minutes: post.minutes })} · {when(post.created_at)}</Text>
          </View>
          <Dots color="#FFFFFF" onPress={() => onMenu(post)} />
        </View>
      </View>
      {!!post.note && <Text style={{ fontFamily: FF.body, fontSize: 16, lineHeight: 22, color: ink.deep, marginTop: 12, paddingHorizontal: 8 }}>{post.note}</Text>}
      <PostActions post={post} onLike={onLike} onComments={onComments} dark={dark} />
    </View>
  );
});

export default steady(function FriendsScreen({ userId, username, visible, onSwipeLockChange, onPact, dark }) {
  const { ink, paper } = getTheme(dark);
  const [posts, setPosts] = useState(null);
  const [failed, setFailed] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [onScreen, setOnScreen] = useState(null);
  const [blocks, setBlocks] = useState(0); // people blocked from here: refreshes the strip
  const [talk, setTalk] = useState(null); // the post whose comments are open
  const at = useRef(0);

  const load = useCallback(async () => {
    at.current = Date.now();
    try { setPosts(await loadFeed(userId)); setFailed(false); } catch { at.current = 0; setFailed(true); }
  }, [userId]);
  useEffect(() => { setPosts(null); setTalk(null); at.current = 0; }, [userId]);
  useEffect(() => { if (visible && userId && Date.now() - at.current > 30_000) load(); }, [visible, userId, load]);
  useEffect(() => onPosted(load), [load]);

  const drop = useCallback((id) => setPosts((l) => l?.filter((p) => p.id !== id)), []);
  const patch = useCallback((id, change) => setPosts((l) => l?.map((p) => (p.id === id ? { ...p, ...change(p) } : p))), []);
  const onCount = useCallback((id, comments) => patch(id, () => ({ comments })), [patch]);
  const liking = useRef(new Set()).current;
  const onLike = useCallback(async (p) => {
    if (liking.has(p.id)) return;
    liking.add(p.id);
    const flip = (q) => ({ liked: !q.liked, likes: q.likes + (q.liked ? -1 : 1) });
    patch(p.id, flip);
    if (!(await likePost(userId, p.id, !p.liked))) { patch(p.id, flip); oops(); }
    liking.delete(p.id);
  }, [userId, patch, liking]);
  const onMenu = useCallback((p) => {
    const who = { id: p.user_id, username: p.profiles?.username };
    if (p.user_id === userId) {
      return menu([[tr("Delete"), () => Alert.alert(tr("Delete this post?"), tr("Your friends won't see it anymore."), [
        { text: tr("Cancel"), style: "cancel" },
        { text: tr("Delete"), style: "destructive", onPress: async () => ((await deletePost(p.id)) ? drop(p.id) : oops()) },
      ]), true]]);
    }
    menu([
      [tr("Report"), () => Alert.alert(tr("Report this post?"), tr("You won't see it again, and we'll look at it within a day."), [
        { text: tr("Cancel"), style: "cancel" },
        { text: tr("Report"), style: "destructive", onPress: async () => ((await reportPost(userId, p.id)) ? drop(p.id) : oops()) },
      ]), true],
      [tr("Block @{{username}}", who), () => confirmBlock(who, () => { setBlocks((n) => n + 1); load(); }), true],
    ]);
  }, [userId, drop, load]);

  const viewed = useRef(({ viewableItems }) => setOnScreen(viewableItems[0]?.item.id ?? null)).current;
  const viewing = useRef({ itemVisiblePercentThreshold: 55 }).current;
  return (
    <>
    <FlatList
      style={{ flex: 1, backgroundColor: paper.warm }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 22, paddingBottom: 40 }}
      showsVerticalScrollIndicator={false} data={posts || []} keyExtractor={(p) => p.id} extraData={`${onScreen}${visible}${dark}`}
      renderItem={({ item }) => <Card post={item} playing={visible && item.id === onScreen} onMenu={onMenu} onLike={onLike} onComments={setTalk} dark={dark} />}
      onViewableItemsChanged={viewed} viewabilityConfig={viewing} initialNumToRender={2} windowSize={5}
      refreshControl={<RefreshControl refreshing={pulling} tintColor={ink.mid} onRefresh={async () => { setPulling(true); await load(); setPulling(false); }} />}
      ListHeaderComponent={<Friends userId={userId} username={username} visible={visible} onSwipeLockChange={onSwipeLockChange} onChanged={load} onPact={onPact} refresh={blocks} dark={dark} />}
      ListEmptyComponent={posts || failed
        ? <Text style={{ fontFamily: FF.bodyMed, fontSize: 16, color: ink.mid, textAlign: "center", marginTop: 60 }}>{failed ? tr("Couldn't load posts") : tr("No posts yet")}</Text>
        : <ActivityIndicator color={ink.mid} style={{ marginTop: 60 }} />}
    />
    <CommentsSheet post={talk} userId={userId} onCount={onCount} onBlocked={() => { setBlocks((n) => n + 1); load(); }} onClose={() => setTalk(null)} dark={dark} />
    </>
  );
});

/** Look it over, say something, post it. `onClose(posted)`. */
export function PostSheet({ userId, recording, title, minutes, onClose, dark }) {
  const { ink, paper, danger } = getTheme(dark);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const first = useTip("post_audience");
  const lift = useSharedValue(0);
  useEffect(() => {
    const move = (to) => (e) => { lift.value = withTiming(to(e), { duration: e.duration || 250, easing: Easing.out(Easing.cubic) }); };
    const up = Keyboard.addListener("keyboardWillShow", move((e) => -e.endCoordinates.height + 24));
    const down = Keyboard.addListener("keyboardWillHide", move(() => 0));
    return () => { up.remove(); down.remove(); };
  }, [lift]);
  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }] }));
  const close = (posted) => { if (busy) return; Keyboard.dismiss(); if (first.due) first.done(); onClose(posted); };
  const post = async () => {
    Keyboard.dismiss(); setBusy(true); setProblem("");
    const why = await publish(userId, recording, { title, minutes, note: note.trim() });
    setBusy(false);
    if (!why) { if (first.due) first.done(); return onClose(true); }
    setProblem({
      flagged: tr("This can't be posted. Drift doesn't allow nudity, violence or hate."),
      limit: tr("You've posted a lot today. Try again tomorrow."),
    }[why] || tr("Couldn't post. Check your connection and try again."));
  };
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 260 }, lifted]}>
      <Sheet onDismiss={() => close(false)} dark={dark}>
        <View style={{ flexDirection: "row", gap: 16, marginBottom: 6 }}>
          <View style={{ width: 118, height: 210, borderRadius: 24, overflow: "hidden", backgroundColor: paper.sand }}>
            <Timelapse recording={recording} style={StyleSheet.absoluteFill} />
          </View>
          <View style={{ flex: 1, height: 210 }}>
            <Text style={{ fontFamily: FF.display, fontSize: 22, lineHeight: 26, letterSpacing: -0.5, color: ink.deep }} numberOfLines={2}>{title}</Text>
            <TextInput
              value={note} onChangeText={setNote} editable={!busy} placeholder={tr("Say something (optional)")} placeholderTextColor={ink.mid}
              multiline maxLength={200} submitBehavior="blurAndSubmit" returnKeyType="done" selectionColor={FIRE.main}
              style={{ flex: 1, marginTop: 12, borderRadius: 24, padding: 16, paddingTop: 14, backgroundColor: paper.card, fontFamily: FF.body, fontSize: 16, lineHeight: 21, color: ink.deep, textAlignVertical: "top" }}
            />
          </View>
        </View>
        {(!!problem || first.due) && <Text accessibilityLiveRegion="polite" style={{ fontFamily: FF.bodyMed, fontSize: 14.5, lineHeight: 20, color: problem ? danger.fg : ink.mid, marginTop: 10, paddingHorizontal: 4 }}>{problem || tr("Only your friends can see it.")}</Text>}
        {busy
          ? <View style={{ height: 60, marginTop: 10, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={ink.deep} /></View>
          : <Button kind="fire" label={tr("Post to friends")} onPress={post} dark={dark} />}
        <Button kind="quiet" label={tr("Not now")} onPress={() => close(false)} disabled={busy} dark={dark} />
      </Sheet>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  who: { position: "absolute", top: 14, left: 16, right: 10, flexDirection: "row", alignItems: "center", gap: 11 },
  titleBar: { position: "absolute", left: 14, bottom: 14, maxWidth: "88%", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: "rgba(7,11,42,0.7)" },
  title: { fontFamily: FF.display, fontSize: 18, lineHeight: 23, color: "#FFFFFF" },
});
