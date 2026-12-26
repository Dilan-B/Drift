/**
 * recordings.js
 * Sessions people filmed of themselves. Everything here stays on the phone unless
 * they post it to friends (posts.js):
 *
 *   Documents/recordings/<taskId>/
 *     f_000123456.jpg   stills while recording; the number is elapsed ms, so a
 *                       session survives the app being killed
 *     s0..s4.jpg        the five that get sent for checking
 *     clip.mp4          the timelapse
 *
 * The list per account is in AsyncStorage. Only ids are stored, because iOS
 * moves the Documents folder when the app updates.
 */
import { NativeModules } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FS from "expo-file-system/legacy";
import { clockText } from "./Motion";

const SAMPLES = 5;
const CLIP_FRAMES = 240; // ten seconds at 24fps
const root = () => `${FS.documentDirectory}recordings/`;
const dirOf = (id) => `${root()}${id}/`;
const listKey = (uid) => `drift_recordings_${uid}`;
const path = (uri) => decodeURI(uri.replace(/^file:\/\//, ""));

/** Milliseconds between stills for a session this long. */
export const frameEvery = (minutes) => Math.max(1000, (minutes * 60_000) / CLIP_FRAMES);

const filesIn = async (id) => (await FS.readDirectoryAsync(dirOf(id)).catch(() => [])).sort();
const framesIn = async (id) => (await filesIn(id)).filter((f) => f.startsWith("f_"));
const msOf = (name) => Number(name.slice(2, -4)) || 0;

export async function startRecording(id) {
  await FS.deleteAsync(dirOf(id), { idempotent: true });
  await FS.makeDirectoryAsync(dirOf(id), { intermediates: true });
}

export async function addFrame(id, from, elapsedMs) {
  const name = `f_${String(Math.round(elapsedMs)).padStart(9, "0")}.jpg`;
  await FS.moveAsync({ from: from.startsWith("file:") ? from : `file://${from}`, to: dirOf(id) + name });
}

/** Where a recording had got to when the app was closed on it. */
export const recordedMs = async (id) => msOf((await framesIn(id)).pop() || "f_0.jpg");

export const dropRecording = (id) => FS.deleteAsync(dirOf(id), { idempotent: true }).catch(() => {});

/** Stills → clip and samples. Without the clip the samples still count as proof. */
export async function finishRecording(uid, task, minutes) {
  const dir = dirOf(task.id), frames = await framesIn(task.id);
  if (!frames.length) return null;
  for (let i = 0; i < SAMPLES; i++) {
    // Spread across the middle: the first and last are the phone being handled.
    const at = Math.round((0.06 + (0.88 * i) / (SAMPLES - 1)) * (frames.length - 1));
    await FS.copyAsync({ from: dir + frames[at], to: `${dir}s${i}.jpg` });
  }
  await NativeModules.TimelapseModule?.make(
    frames.map((f) => path(dir + f)), frames.map((f) => clockText(msOf(f) / 1000)), task.title, path(`${dir}clip.mp4`),
  ).catch((e) => { if (__DEV__) console.warn("timelapse", e?.message); });
  await Promise.all(frames.map((f) => FS.deleteAsync(dir + f, { idempotent: true })));
  const list = (await readList(uid)).filter((r) => r.id !== task.id);
  await AsyncStorage.setItem(listKey(uid), JSON.stringify([{ id: task.id, title: task.title, minutes, at: Date.now() }, ...list]));
  return getRecording(task.id);
}

const readList = async (uid) => {
  try { return JSON.parse(await AsyncStorage.getItem(listKey(uid))) || []; } catch { return []; }
};

/** { clip, samples } for a finished recording, else null. */
export async function getRecording(id) {
  const files = await filesIn(id), dir = dirOf(id);
  const samples = files.filter((f) => /^s\d\.jpg$/.test(f)).map((f) => dir + f);
  if (!samples.length) return null;
  return { id, clip: files.includes("clip.mp4") ? `${dir}clip.mp4` : null, samples, thumb: samples[samples.length >> 1] };
}

export async function listRecordings(uid) {
  const rows = await Promise.all((await readList(uid)).map(async (r) => ({ ...r, ...(await getRecording(r.id)) })));
  return rows.filter((r) => r.samples);
}

export async function deleteRecording(uid, id) {
  await dropRecording(id);
  await AsyncStorage.setItem(listKey(uid), JSON.stringify((await readList(uid)).filter((r) => r.id !== id)));
}

export async function markPosted(uid, id) {
  await AsyncStorage.setItem(listKey(uid), JSON.stringify((await readList(uid)).map((r) => (r.id === id ? { ...r, posted: true } : r))));
}

/** Account deletion. */
export async function clearRecordings(uid) {
  await Promise.all((await readList(uid)).map((r) => dropRecording(r.id)));
  await AsyncStorage.removeItem(listKey(uid)).catch(() => {});
}
