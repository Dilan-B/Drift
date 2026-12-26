/**
 * camera.js
 * The one door to react-native-vision-camera. It throws on import where its
 * native half is missing (Expo Go), and recording then isn't offered.
 */
export const camera = {};
try { Object.assign(camera, require("react-native-vision-camera")); } catch {}
