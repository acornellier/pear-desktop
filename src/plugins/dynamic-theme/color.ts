// Just enough color math for recoloring: CSS color parsing and sRGB <-> OKLCH.

export type Oklch = { l: number; c: number; h: number; a: number };

const NAMED: Record<string, [number, number, number, number]> = {
  white: [255, 255, 255, 1],
  black: [0, 0, 0, 1],
};

/** Matches the color literals YouTube Music's stylesheets use. */
export const COLOR_TOKEN =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\([^()]*\)|\b(?:white|black)\b/gi;

export const parseColor = (
  text: string,
): [number, number, number, number] | null => {
  const s = text.trim().toLowerCase();
  if (s in NAMED) return NAMED[s];
  if (s.startsWith('#')) {
    let hex = s.slice(1);
    if (hex.length <= 4) hex = hex.replace(/./g, (ch) => ch + ch);
    const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), hex.length === 8 ? n(6) / 255 : 1];
  }
  const m = /^rgba?\(([^()]*)\)$/.exec(s);
  if (!m) return null;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channel = (p: string) =>
    p.endsWith('%') ? (parseFloat(p) * 255) / 100 : parseFloat(p);
  const alpha = (p?: string) =>
    p === undefined ? 1 : p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p);
  const rgba: [number, number, number, number] = [
    channel(parts[0]),
    channel(parts[1]),
    channel(parts[2]),
    alpha(parts[3]),
  ];
  return rgba.some(Number.isNaN) ? null : rgba;
};

const toLinear = (v: number) => {
  const x = v / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};

type Matrix = readonly [Vec3, Vec3, Vec3];
type Vec3 = readonly [number, number, number];

const multiply = (m: Matrix, v: Vec3): Vec3 => {
  const row = (r: Vec3) => {
    const terms = r.map((k, i) => k * v[i]);
    return terms[0] + terms[1] + terms[2];
  };
  return [row(m[0]), row(m[1]), row(m[2])];
};

// Linear sRGB -> LMS cone response, and cube-rooted LMS -> OKLab (Ottosson).
const TO_LMS: Matrix = [
  [0.4122214708, 0.5363325363, 0.0514459929],
  [0.2119034982, 0.6806995451, 0.1073969566],
  [0.0883024619, 0.2817188376, 0.6299787005],
];
const TO_LAB: Matrix = [
  [0.2104542553, 0.793617785, -0.0040720468],
  [1.9779984951, -2.428592205, 0.4505937099],
  [0.0259040371, 0.7827717662, -0.808675766],
];

export const rgbToOklch = (r: number, g: number, b: number, a = 1): Oklch => {
  const lms = multiply(TO_LMS, [toLinear(r), toLinear(g), toLinear(b)]);
  const [L, A, B] = multiply(TO_LAB, [
    Math.cbrt(lms[0]),
    Math.cbrt(lms[1]),
    Math.cbrt(lms[2]),
  ]);
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h, a };
};

export const parseOklch = (text: string): Oklch | null => {
  const rgba = parseColor(text);
  return rgba ? rgbToOklch(...rgba) : null;
};

const round = (n: number, digits = 3) => Number(n.toFixed(digits));

export const formatOklch = (
  l: number | string,
  c: number | string,
  h: number | string,
  a = 1,
) => {
  const fmt = (v: number | string) => (typeof v === 'number' ? round(v) : v);
  return a >= 1
    ? `oklch(${fmt(l)} ${fmt(c)} ${fmt(h)})`
    : `oklch(${fmt(l)} ${fmt(c)} ${fmt(h)} / ${round(a)})`;
};
