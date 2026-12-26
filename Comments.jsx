/**
 * Comments.jsx
 * Under a post in the feed: like it, and the sheet with what friends said.
 * Data: posts.js. The server screens every comment before anyone sees it.
 */
import React, { memo, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Text, TextInput, View, useWindowDimensions } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Avatar, Sheet, confirmBlock } from "./Friends";
import { ChatIcon } from "./Icons";
import { Press } from "./Motion";
import { FF, FIRE, getTheme } from "./theme";
import { addComment, deleteComment, loadComments, reportComment } from "./posts";
import { Dots, menu, when } from "./postBits";
import { tr } from "./i18n";

const LIKED = "#E8445A";

function Heart({ on, color }) {
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24" fill="none">
      <Path d="M12 20.300C6.200 16.300 3 13.100 3 9.200A4.700 4.700 0 0 1 7.700 4.500c1.800 0 3.400.9 4.300 2.400.9-1.500 2.500-2.400 4.300-2.400A4.700 4.700 0 0 1 21 9.200c0 3.900-3.200 7.100-9 11.100z" fill={on ? LIKED : "none"} stroke={on ? LIKED : color} strokeWidth={2.1} strokeLinejoin="round" />
    </Svg>
  );
}

export const PostActions = memo(function PostActions({ post, onLike, onComments, dark }) {
  const { ink } = getTheme(dark);
  const box = { flexDirection: "row", alignItems: "center", gap: 7, minWidth: 56, height: 48, paddingHorizontal: 8 };
  const count = { fontFamily: FF.bodyBold, fontSize: 16, color: ink.deep };
  return (
    <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
      <Press onPress={() => onLike(post)} style={box} accessibilityRole="button" accessibilityState={{ selected: post.liked }} accessibilityLabel={`${tr("Like")}, ${post.likes}`}>
        <Heart on={post.liked} color={ink.deep} />{post.likes > 0 && <Text style={count}>{post.likes}</Text>}
      </Press>
      <Press onPress={() => onComments(post)} style={box} accessibilityRole="button" accessibilityLabel={`${tr("Comments")}, ${post.comments}`}>
        <ChatIcon size={25} color={ink.deep} strokeWidth={2.1} />{post.comments > 0 && <Text style={count}>{post.comments}</Text>}
      </Press>
    </View>
  );
});

/** `onCount(id, n)` keeps the number under the post right; `onBlocked` reloads the feed. */
export default function CommentsSheet({ post, userId, onCount, onBlocked, onClose, dark }) {
  const { height: H } = useWindowDimensions();
  return (
    <Sheet visible={!!post} onClose={onClose} dark={dark}>
      {!!post && <Thread key={post.id} post={post} userId={userId} onCount={onCount} onBlocked={onBlocked} max={H * 0.42} dark={dark} />}
    </Sheet>
  );
}

function Thread({ post, userId, onCount, onBlocked, max, dark }) {
  const { ink, paper, danger } = getTheme(dark);
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const scroll = useRef(null), alive = useRef(true);

  const load = async () => {
    try { const l = await loadComments(post.id); if (alive.current) { setList(l); setFailed(false); onCount(post.id, l.length); } }
    catch { if (alive.current) setFailed(true); }
  };
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, []);

  const send = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true); setProblem("");
    const why = await addComment(post.id, body);
    if (!alive.current) return;
    if (!why) { setDraft(""); await load(); if (alive.current) setBusy(false); return; }
    setBusy(false);
    setProblem({
      flagged: tr("This can't be posted. Drift doesn't allow nudity, violence or hate."),
      limit: tr("You've commented a lot today. Try again tomorrow."),
      gone: tr("This post isn't available anymore."),
    }[why] || tr("Couldn't post. Check your connection and try again."));
  };

  const act = (work) => async () => ((await work()) ? load() : Alert.alert(tr("Something went wrong"), tr("Please try again.")));
  const more = (c) => {
    const who = { id: c.user_id, username: c.profiles?.username };
    const remove = [tr("Delete"), act(() => deleteComment(c.id)), true];
    if (c.user_id === userId) return menu([remove]);
    menu([
      [tr("Report"), () => Alert.alert(tr("Report this comment?"), tr("You won't see it again, and we'll look at it within a day."), [
        { text: tr("Cancel"), style: "cancel" },
        { text: tr("Report"), style: "destructive", onPress: act(() => reportComment(userId, c.id)) },
      ]), true],
      ...(post.user_id === userId ? [remove] : []),
      [tr("Block @{{username}}", who), () => confirmBlock(who, () => { load(); onBlocked(); }), true],
    ]);
  };

  const ready = !!draft.trim() && !busy;
  return (
    <View>
      <Text style={{ fontFamily: FF.display, fontSize: 28, letterSpacing: -0.8, color: ink.deep, marginBottom: 10 }}>{tr("Comments")}</Text>
      {list ? (
        <FlatList
          ref={scroll} data={list} keyExtractor={(c) => c.id} style={{ maxHeight: max, flexGrow: 0 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={<Text style={{ fontFamily: FF.bodyMed, fontSize: 16, color: ink.mid, textAlign: "center", paddingVertical: 34 }}>{tr("No comments yet")}</Text>}
          renderItem={({ item: c }) => (
            <View style={{ flexDirection: "row", gap: 12, paddingVertical: 10 }}>
              <Avatar name={c.profiles?.username || ""} uri={c.profiles?.avatar_url} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: FF.bodyBold, fontSize: 15, color: ink.deep }} numberOfLines={1}>{c.profiles?.username || ""}<Text style={{ fontFamily: FF.body, fontSize: 13.5, color: ink.mid }}>  {when(c.created_at)}</Text></Text>
                <Text style={{ fontFamily: FF.body, fontSize: 16, lineHeight: 22, color: ink.deep, marginTop: 2 }}>{c.body}</Text>
              </View>
              <Dots color={ink.mid} onPress={() => more(c)} />
            </View>
          )}
        />
      ) : failed
        ? <Press onPress={() => { setFailed(false); load(); }} style={{ paddingVertical: 34 }}><Text style={{ fontFamily: FF.bodyMed, fontSize: 16, color: ink.mid, textAlign: "center" }}>{tr("Couldn't load comments. Tap to try again.")}</Text></Press>
        : <ActivityIndicator color={ink.mid} style={{ paddingVertical: 34 }} />}
      {!!problem && <Text accessibilityLiveRegion="polite" style={{ fontFamily: FF.bodyMed, fontSize: 14.5, lineHeight: 20, color: danger.fg, marginTop: 8 }}>{problem}</Text>}
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10, marginTop: 12 }}>
        <TextInput
          value={draft} onChangeText={setDraft} editable={!busy} placeholder={tr("Add a comment")} placeholderTextColor={ink.mid} accessibilityLabel={tr("Add a comment")}
          multiline maxLength={300} selectionColor={FIRE.main}
          style={{ flex: 1, minHeight: 52, maxHeight: 120, borderRadius: 26, paddingHorizontal: 20, paddingTop: 15, paddingBottom: 15, backgroundColor: paper.card, fontFamily: FF.body, fontSize: 16, lineHeight: 21, color: ink.deep }}
        />
        <Press onPress={send} disabled={!ready} haptic="Medium" accessibilityLabel={tr("Send")} style={{ width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: ready || busy ? FIRE.main : ink.ghost }}>
          {busy ? <ActivityIndicator color={FIRE.onFire} /> : (
            <Svg width={24} height={24} viewBox="0 0 24 24" fill="none"><Path d="M12 19V5M6 11l6-6 6 6" stroke={ready ? FIRE.onFire : ink.mid} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" /></Svg>
          )}
        </Press>
      </View>
    </View>
  );
}
