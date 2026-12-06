// Picks an accent from album art: the most vivid hue that covers a fair share
// of the cover, like Spotify's dynamic themes, rather than the average color
// (which is usually mud).

import { rgbToOklch } from './color';

export type Accent = { hue: number; chroma: number };

// Pear green, for covers with no color in them and before anything plays.
export const DEFAULT_ACCENT: Accent = { hue: 130, chroma: 0.14 };

const SIZE = 48;
const BUCKETS = 24; // 15 degrees of hue each

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${url}`));
    img.src = url;
  });

export const accentFromImage = async (url: string): Promise<Accent | null> => {
  const img = await loadImage(url);
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);

  const score = new Float64Array(BUCKETS);
  const sinSum = new Float64Array(BUCKETS);
  const cosSum = new Float64Array(BUCKETS);
  const chromas: number[][] = Array.from({ length: BUCKETS }, () => []);
  let colorful = 0;

  for (let i = 0; i < data.length; i += 4) {
    const { l, c, h } = rgbToOklch(data[i], data[i + 1], data[i + 2]);
    // Greys, near-black and near-white say nothing about the cover's color.
    if (c < 0.05 || l < 0.25 || l > 0.92) continue;
    colorful++;
    const bucket = Math.floor(h / (360 / BUCKETS)) % BUCKETS;
    // Vividness counts more than area, but a speck can't win on its own.
    const weight = c * c;
    score[bucket] += weight;
    const rad = (h * Math.PI) / 180;
    sinSum[bucket] += Math.sin(rad) * weight;
    cosSum[bucket] += Math.cos(rad) * weight;
    chromas[bucket].push(c);
  }

  // A mostly black-and-white cover.
  if (colorful < SIZE * SIZE * 0.03) return null;

  // Neighbouring buckets reinforce each other: a gradient across two buckets
  // shouldn't lose to a flat color in one.
  let best = 0;
  let bestScore = -1;
  for (let b = 0; b < BUCKETS; b++) {
    const neighbours =
      score[(b + 1) % BUCKETS] + score[(b + BUCKETS - 1) % BUCKETS];
    const half = neighbours * 0.5;
    const s = score[b] + half;
    if (s > bestScore) {
      bestScore = s;
      best = b;
    }
  }

  let hue = (Math.atan2(sinSum[best], cosSum[best]) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  const sorted = chromas[best].sort((x, y) => x - y);
  const chroma =
    sorted[Math.floor(sorted.length * 0.75)] ?? DEFAULT_ACCENT.chroma;
  // Floor: a dull cover still gets a visible accent. Cap: stays inside sRGB at
  // the lightnesses the theme uses, so the browser doesn't clip the hue.
  return { hue, chroma: Math.min(Math.max(chroma, 0.09), 0.16) };
};
