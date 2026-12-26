// ── Drift theme tokens ────────────────────────────────────────
// Aesthetic direction: a living sky.
// The app sits on a sky whose sun (moon, in dark mode) is your screen time: up
// when you have some, below the horizon when you don't (Sky.jsx). Cobalt is the
// interface colour. Meadow green is kept for "go": start, record, open the door.

export const LIGHT = {
  ink: {
    void:   "#070B1F",
    deep:   "#0E1B3D",    // primary text
    mid:    "#55628A",    // secondary text
    faint:  "#7583A8",    // tertiary
    ghost:  "rgba(14,27,61,0.05)",
    border: "rgba(14,27,61,0.09)",
    hairline: "rgba(14,27,61,0.06)",
  },
  paper: {
    warm:   "#F3F7FE",    // canvas
    card:   "#FFFFFF",    // raised surfaces
    cream:  "#FAFCFF",
    sand:   "#E9F0FC",    // insets
    dash:   "rgba(14,27,61,0.16)",
  },
  earn: {
    deep:    "#2450F0",   // primary buttons, white text
    deepHi:  "#4C74F5",
    sage:    "#2450F0",   // interface accent
    sageLo:  "#E0E9FF",
    sageDot: "#4C74F5",
    terra:   "#2450F0",
    terraLo: "#E0E9FF",
    green:   "#0E9F6E",   // done / success
    greenLo: "#DDF6EC",
    greenD:  "#0A6B4B",
    blue:    "#2450F0",
    blueLo:  "#E0E9FF",
    clay:    "#2EC27E",   // go
    clayLo:  "#DDF6EC",
    bark:    "#0E8A5F",
    barkLo:  "rgba(46,194,126,0.10)",
    barkInk: "#0A6B4B",
  },
  danger: { fg: "#D33A4B", bg: "rgba(211,58,75,0.09)", border: "rgba(211,58,75,0.20)" },
};

export const DARK = {
  ink: {
    void:   "#000000",
    deep:   "#EEF3FF",
    mid:    "#A9B6DC",
    faint:  "#7C8AB8",
    ghost:  "rgba(150,180,255,0.08)",
    border: "rgba(150,180,255,0.18)",
    hairline: "rgba(150,180,255,0.12)",
  },
  paper: {
    warm:   "#070B1F",    // canvas
    card:   "#121A3A",    // raised surfaces
    cream:  "#18224A",
    sand:   "#0C122B",    // insets sit below the canvas
    dash:   "rgba(150,180,255,0.24)",
  },
  earn: {
    deep:    "#8FB4FF",   // primary buttons, dark text
    deepHi:  "#B9D0FF",
    sage:    "#8FB4FF",
    sageLo:  "rgba(143,180,255,0.16)",
    sageDot: "#8FB4FF",
    terra:   "#8FB4FF",
    terraLo: "rgba(143,180,255,0.16)",
    green:   "#4ADFA5",
    greenLo: "rgba(74,223,165,0.15)",
    greenD:  "#A6F3D3",
    blue:    "#8FB4FF",
    blueLo:  "rgba(143,180,255,0.15)",
    clay:    "#4ADFA5",
    clayLo:  "rgba(74,223,165,0.18)",
    bark:    "#7FE8C0",
    barkLo:  "rgba(127,232,192,0.15)",
    barkInk: "#BDF5DE",
  },
  danger: { fg: "#FF8B96", bg: "rgba(255,139,150,0.13)", border: "rgba(255,139,150,0.26)" },
};

// The accents, the same in both modes: `hot` is the sun, `main` the green of the
// door and every "go" button. `onFire` is text on either.
export const FIRE = { hot: "#FFD23F", main: "#2EC27E", deep: "#0E8A5F", onFire: "#04231A" };

// ── Shared effects ───────────────────────────────────────────
// The same visual language in both modes: primary CTAs are light sources
// (soft colored glow, not gray drop shadows), and hero surfaces get quiet
// "aurora" pools — mint + clay — behind their content.
LIGHT.fx = {
  glow: {
    shadowColor: "#2450F0",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 5,
  },
  auroraMint: "transparent",
  auroraClay: "transparent",
};
DARK.fx = {
  glow: {
    shadowColor: "#8FB4FF",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
  },
  auroraMint: "transparent",
  auroraClay: "transparent",
};

export const getTheme = (dark) => dark ? DARK : LIGHT;

// ── Typography tokens ────────────────────────────────────────
// Onest for reading, Unbounded for numbers and the wordmark. Both cover
// Cyrillic and Vietnamese. Weights are separate families, so never set fontWeight.
export const FF = {
  display:  "Onest_800ExtraBold",
  serif:    "Onest_800ExtraBold",
  serifReg: "Onest_600SemiBold",
  body:     "Onest_400Regular",
  bodyMed:  "Onest_600SemiBold",
  bodyBold: "Onest_700Bold",
  mark:     "Unbounded_800ExtraBold",
  num:      "Unbounded_700Bold",   // clocks, minutes, big moments
  kicker:   "Onest_600SemiBold",
};
