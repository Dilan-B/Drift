/**
 * retired.js
 * Features removed in the relaunch left things running in iOS that outlive the
 * code: the nightly sleep-guard reminder and the place geofences. Without this,
 * an updated phone would keep reminding people about a feature that is gone, and
 * keep watching their location for nothing. Runs once per install.
 *
 * It is also why expo-location is still a dependency. Once everyone has been
 * through this version, delete this file, expo-location, expo-task-manager and
 * the location usage strings together.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const DONE_KEY = "drift_retired_v2";

export async function retireOldFeatures() {
  if (await AsyncStorage.getItem(DONE_KEY)) return;
  const Notifications = require("expo-notifications");
  await Notifications.cancelScheduledNotificationAsync("drift-sleepguard-bedtime").catch(() => {});
  const Location = require("expo-location");
  const task = "drift-place-geofence";
  if (await Location.hasStartedGeofencingAsync(task).catch(() => false)) {
    await Location.stopGeofencingAsync(task); // a failure throws, so the next launch tries again
  }
  await AsyncStorage.setItem(DONE_KEY, "1");
}
