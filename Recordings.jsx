/**
 * Recordings.jsx
 * The timelapses you've made: a strip on Profile, and a full-screen viewer to
 * watch, post, share or delete one. They live on this phone (recordings.js).
 */
import React, { useEffect, useState } from "react";
import { Alert, Image, Modal, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { FF, FIRE, getTheme } from "./theme";
import { CloseIcon } from "./Icons";
import { Press } from "./Motion";
import { deleteRecording, listRecordings } from "./recordings";
import { PostSheet } from "./Feed";
import Timelapse from "./Timelapse";
import { tr } from "./i18n";

function Viewer({ item, userId, onClose, onDelete, onPosted, dark }) {
  const [posting, setPosting] = useState(false);
  const share = () => Share.share({ url: item.clip || item.thumb }).catch(() => {});
  const remove = () => Alert.alert(tr("Delete this timelapse?"), tr("It's only on this phone, so it can't be brought back."), [
    { text: tr("Cancel"), style: "cancel" },
    { text: tr("Delete"), style: "destructive", onPress: onDelete },
  ]);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#0A1038", paddingTop: 66 }}>
        {/* Sits above the buttons, so they never cover the clip's own clock. */}
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <View style={{ height: "100%", maxWidth: "100%", aspectRatio: 9 / 16, borderRadius: 34, overflow: "hidden", backgroundColor: "#000000" }}>
            <Timelapse recording={item} style={StyleSheet.absoluteFill} />
          </View>
        </View>
        <Press onPress={onClose} accessibilityLabel={tr("Close")} hitSlop={10} style={st.close}><CloseIcon size={19} color="#FFFFFF" strokeWidth={2.4} /></Press>
        {!item.posted && (
          <Press onPress={() => setPosting(true)} haptic="Medium" style={[st.button, { marginHorizontal: 22, marginTop: 18, backgroundColor: FIRE.main }]}><Text style={[st.text, { color: FIRE.onFire }]}>{tr("Post to friends")}</Text></Press>
        )}
        <View style={[st.bar, !item.posted && { paddingTop: 10 }]}>
          <Press onPress={share} haptic="Medium" style={[st.button, { flex: 1, backgroundColor: "#FFFFFF" }]}><Text style={[st.text, { color: "#0E1B3D" }]}>{tr("Share or save")}</Text></Press>
          <Press onPress={remove} style={[st.button, { paddingHorizontal: 24, backgroundColor: "rgba(255,255,255,0.16)" }]}><Text style={st.text}>{tr("Delete")}</Text></Press>
        </View>
        {posting && <PostSheet userId={userId} recording={item} title={item.title} minutes={item.minutes} dark={dark} onClose={(posted) => { setPosting(false); if (posted) onPosted(); }} />}
      </View>
    </Modal>
  );
}

export default function Recordings({ userId, visible, onSwipeLockChange, dark }) {
  const { ink, paper } = getTheme(dark);
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(null);
  const load = () => listRecordings(userId).then(setItems).catch(() => {});
  useEffect(() => { if (visible && userId) load(); }, [visible, userId]);
  if (!items.length) return null;
  return (
    <View style={{ backgroundColor: paper.card, borderRadius: 34, paddingVertical: 20, marginTop: 16 }}>
      <Text style={{ fontFamily: FF.display, fontSize: 22, letterSpacing: -0.5, color: ink.deep, paddingHorizontal: 20 }}>{tr("Your timelapses")}</Text>
      <ScrollView
        horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 20, paddingTop: 16 }}
        onTouchStart={() => onSwipeLockChange?.(true)} onTouchEnd={() => onSwipeLockChange?.(false)}
        onTouchCancel={() => onSwipeLockChange?.(false)} onScrollEndDrag={() => onSwipeLockChange?.(false)}
      >
        {items.map((r) => (
          <Press key={r.id} onPress={() => setOpen(r)} style={{ width: 108 }}>
            <Image source={{ uri: r.thumb }} style={{ width: 108, height: 160, borderRadius: 22, backgroundColor: paper.sand }} />
            <Text style={{ fontFamily: FF.bodyBold, fontSize: 14, color: ink.deep, marginTop: 8 }} numberOfLines={1}>{r.title}</Text>
            <Text style={{ fontFamily: FF.body, fontSize: 13, color: ink.mid }}>{tr("{{minutes}} minutes", { minutes: r.minutes })}</Text>
          </Press>
        ))}
      </ScrollView>
      {!!open && <Viewer item={open} userId={userId} dark={dark} onPosted={() => { setOpen({ ...open, posted: true }); load(); }} onClose={() => setOpen(null)} onDelete={() => { const { id } = open; setOpen(null); deleteRecording(userId, id).then(load); }} />}
    </View>
  );
}

const st = StyleSheet.create({
  close: { position: "absolute", top: 80, right: 36, width: 46, height: 46, borderRadius: 23, backgroundColor: "rgba(7,11,42,0.6)", alignItems: "center", justifyContent: "center" },
  bar: { flexDirection: "row", gap: 10, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 40 },
  button: { height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center" },
  text: { fontFamily: FF.display, fontSize: 16, color: "#FFFFFF" },
});
