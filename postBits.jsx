/** postBits.jsx — small pieces the feed, comments and profile share. */
import React from "react";
import { ActionSheetIOS, Alert, Platform } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { Press } from "./Motion";
import { getLanguage, tr } from "./i18n";

export const when = (iso) => {
  const d = new Date(iso), today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(getLanguage(), today ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric" });
};

/** A system menu; `items` are [label, onPress, destructive]. */
export function menu(items) {
  if (Platform.OS !== "ios") return Alert.alert("", "", [...items.map(([text, onPress]) => ({ text, onPress })), { text: tr("Cancel"), style: "cancel" }]);
  ActionSheetIOS.showActionSheetWithOptions({
    options: [...items.map((i) => i[0]), tr("Cancel")], cancelButtonIndex: items.length,
    destructiveButtonIndex: items.flatMap((i, n) => (i[2] ? [n] : [])),
  }, (n) => items[n]?.[1]());
}

export function Dots({ color, onPress }) {
  return (
    <Press onPress={onPress} accessibilityLabel={tr("More options")} hitSlop={6} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Svg width={22} height={22} viewBox="0 0 24 24">{[5, 12, 19].map((x) => <Circle key={x} cx={x} cy={12} r={2.1} fill={color} />)}</Svg>
    </Press>
  );
}

const LIKED = "#E8445A";

export function Heart({ on, color, size = 26 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 20.300C6.200 16.300 3 13.100 3 9.200A4.700 4.700 0 0 1 7.700 4.500c1.800 0 3.400.9 4.300 2.400.9-1.500 2.500-2.400 4.300-2.400A4.700 4.700 0 0 1 21 9.200c0 3.900-3.200 7.100-9 11.100z" fill={on ? LIKED : "none"} stroke={on ? LIKED : color} strokeWidth={2.1} strokeLinejoin="round" />
    </Svg>
  );
}
