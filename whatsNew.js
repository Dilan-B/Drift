/**
 * whatsNew.js
 * Who gets the "everything is new" tour (TutorialOverlay kind="update"): personal
 * accounts that existed before this version, once each, on their first launch.
 * New accounts get the normal tutorial and are marked as having seen this.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const key = (uid) => `drift_whats_new_v2_${uid}`;
const DAY = 24 * 60 * 60_000;

// The tour says Drift is free through 30 January, so it stops after that rather
// than tell someone who updates late something that is no longer true.
const FREE_UNTIL = new Date(2027, 0, 31).getTime();

/** `user`: the Supabase auth user. */
export async function whatsNewDue(user) {
  if (!user?.id || Date.now() >= FREE_UNTIL) return false;
  // An account made in the last day never knew the old app. Email sign-ups
  // confirmed from a link arrive here without anything else to mark them new.
  if (Date.now() - new Date(user.created_at).getTime() < DAY) return false;
  return !(await AsyncStorage.getItem(key(user.id)).catch(() => "1"));
}

export const markWhatsNewSeen = (uid) => {
  if (uid) AsyncStorage.setItem(key(uid), "1").catch(() => {});
};
