/** Timelapse.jsx — a clip on a loop, or its middle still if there's no clip. */
import React from "react";
import { Image, Platform, UIManager, requireNativeComponent } from "react-native";

let Player = null;
try { if (Platform.OS === "ios" && UIManager.getViewManagerConfig?.("TimelapsePlayer")) Player = requireNativeComponent("TimelapsePlayer"); } catch {}

export default function Timelapse({ recording, style }) {
  return Player && recording.clip
    ? <Player source={recording.clip} style={style} />
    : <Image source={{ uri: recording.thumb }} style={style} />;
}
