/** Color directions (D-038). Values chosen with the owner on the preview canvas. */

export type Palette = {
  bg: string; // window background
  bar: string; // top bar
  surf: string; // menus, dialogs, cards
  code: string; // code blocks, inline code
  text: string;
  muted: string; // secondary text
  line: string; // borders
  accent: string; // brand accent (buttons, active, links)
  mark: string; // highlighter (hex) ...
  markAlpha: number; // ... painted with this alpha over bg
  str: string; // code: strings
  kw: string; // code: keywords
  var: string; // code: variables
  warn: string; // status: attention (distinct from the accent)
  danger: string; // status: error / destructive
};

export type DirectionId = "iris" | "aurora" | "ember";

export const DIRECTIONS: Record<DirectionId, { name: string; dark: Palette; light: Palette }> = {
  iris: {
    name: "Iris",
    dark: {
      bg: "#14122B", bar: "#19163A", surf: "#201C40", code: "#0F0D22", text: "#ECEAF7", muted: "#A6A1CC",
      line: "#2D2852", accent: "#A78BFA", mark: "#FACC15", markAlpha: 0.3, str: "#C4B5FD", kw: "#A78BFA",
      var: "#FCD34D", warn: "#FBBF24", danger: "#F87171",
    },
    light: {
      bg: "#F7F6FC", bar: "#EEECF8", surf: "#FFFFFF", code: "#F0EEFA", text: "#1D1A33", muted: "#5F5A80",
      line: "#E1DEF2", accent: "#6D28D9", mark: "#FDE68A", markAlpha: 1, str: "#6D28D9", kw: "#5B21B6",
      var: "#92400E", warn: "#B45309", danger: "#B91C1C",
    },
  },
  aurora: {
    name: "Aurora",
    dark: {
      bg: "#0E1621", bar: "#121D2A", surf: "#182536", code: "#0A121B", text: "#E6EEF3", muted: "#93A7B6",
      line: "#223244", accent: "#2DD4BF", mark: "#FACC15", markAlpha: 0.3, str: "#A7F3D0", kw: "#5EEAD4",
      var: "#FCD34D", warn: "#FBBF24", danger: "#F87171",
    },
    light: {
      bg: "#F5F8FA", bar: "#EAF0F3", surf: "#FFFFFF", code: "#EEF3F6", text: "#14212B", muted: "#536472",
      line: "#D7E1E7", accent: "#0F766E", mark: "#FDE68A", markAlpha: 1, str: "#047857", kw: "#0F766E",
      var: "#92400E", warn: "#B45309", danger: "#B91C1C",
    },
  },
  ember: {
    name: "Ember",
    dark: {
      bg: "#16120F", bar: "#1C1714", surf: "#241C17", code: "#100C0A", text: "#F3ECE7", muted: "#AD9C91",
      line: "#33271F", accent: "#FF7A59", mark: "#FACC15", markAlpha: 0.3, str: "#FDBA74", kw: "#FF9B7F",
      var: "#93C5FD", warn: "#FBBF24", danger: "#F87171",
    },
    light: {
      bg: "#FBF7F4", bar: "#F3ECE6", surf: "#FFFFFF", code: "#F6EFEA", text: "#241A15", muted: "#685850",
      line: "#E8DDD4", accent: "#C2410C", mark: "#FDE68A", markAlpha: 1, str: "#9A3412", kw: "#C2410C",
      var: "#1D4ED8", warn: "#B45309", danger: "#B91C1C",
    },
  },
};
