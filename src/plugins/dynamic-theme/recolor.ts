// Rebuilds YouTube Music's palette from its own stylesheets.
//
// YouTube Music only ships a dark theme, so instead of hand-written overrides
// (which rot whenever YouTube changes its CSS) this reads every rule the page
// has, recolors each color literal, and emits a mirror rule with the same
// selector. Same selector means same specificity, and adopted stylesheets come
// after the document's, so each mirror rule wins exactly where its original
// did and nowhere else.
//
// Neutrals are tinted toward the accent hue through CSS variables, so a new
// album only changes a few variables instead of rebuilding the sheet.

import { COLOR_TOKEN, formatOklch, parseOklch } from './color';

export type Mode = 'light' | 'dark';

export const VAR_HUE = '--dt-hue';
export const VAR_CHROMA = '--dt-chroma';
export const VAR_TINT = '--dt-tint';

const HUE = `var(${VAR_HUE})`;

// Lightness of the accent in each mode: dark enough to read on white, light
// enough to read on black.
export const ACCENT_L: Record<Mode, number> = { light: 0.55, dark: 0.8 };

export const accentColor = (mode: Mode, alpha = 1) =>
  formatOklch(ACCENT_L[mode], `var(${VAR_CHROMA})`, HUE, alpha);

const tinted = (l: number, chroma: number, a: number) =>
  formatOklch(l, `calc(var(${VAR_TINT}) * ${chroma})`, HUE, a);

// Dark palette lightness -> light palette lightness. Backgrounds (dark) become
// near-white with elevation compressed, text (light) becomes near-black, and
// the mid-greys in between stay readable on both.
const invertLightness = (l: number) => {
  if (l <= 0.35) {
    const drop = 0.12 * l;
    return 0.99 - drop;
  }
  if (l >= 0.6) return 1.2 - l;
  const t = (l - 0.35) / 0.25;
  const span = t * (0.6 - 0.948);
  return 0.948 + span;
};

// YouTube's brand reds and pinks: progress bar, sliders, badges.
const isBrandRed = (c: number, h: number) => c > 0.15 && (h < 40 || h > 330);

const recolorToken = (
  token: string,
  mode: Mode,
  shadow: boolean,
): string | null => {
  const color = parseOklch(token);
  if (!color) return null;
  const { l, c, h, a } = color;
  if (a === 0) return null;
  // Translucent black. Shadows stay shadows; elsewhere it's a scrim fading
  // into the page background, which in light mode has to fade into white.
  if (a < 1 && l < 0.05 && (shadow || mode === 'dark')) return null;

  if (isBrandRed(c, h)) return accentColor(mode, a);
  if (c > 0.04) {
    // Other real colors (links, warnings) keep their hue; in light mode the
    // bright ones are darkened so they read on white.
    if (mode === 'dark' || l < 0.7) return null;
    return formatOklch(0.55, Math.min(c, 0.16), h, a);
  }

  if (mode === 'dark') return tinted(l, l < 0.4 ? 0.018 : 0.01, a);
  const lightL = invertLightness(l);
  // A white wash over a dark image needs more opacity than the black wash it
  // replaces, or the image shows through as mud.
  // White overlays (cards, chips, the search box, hover) turn into dark ones;
  // at the original opacity they read as dull grey, so lighten them a little.
  let alpha = a;
  if (a < 1 && l < 0.05) alpha = Math.min(1, a * 1.45);
  else if (a < 1 && l > 0.95) alpha = a * 0.7;
  return tinted(lightL, lightL > 0.85 ? 0.016 : 0.025, alpha);
};

const cache = new Map<string, string>();

const SHADOW = /shadow|filter/;

export const recolorValue = (value: string, mode: Mode, property = '') => {
  const shadow = SHADOW.test(property);
  const key = `${mode}|${shadow}|${value}`;
  let result = cache.get(key);
  if (result === undefined) {
    result = value.replace(
      COLOR_TOKEN,
      (token) => recolorToken(token, mode, shadow) ?? token,
    );
    cache.set(key, result);
  }
  return result;
};

const HAS_COLOR = /#[0-9a-f]{3,8}\b|rgba?\(|\b(?:white|black)\b/i;

// Things whose colors must stay as YouTube made them: they sit on top of
// album art and video, which doesn't change with the theme.
const KEEP =
  /logo|thumbnail-overlay|overlay-(?:icon|text)|ytmusic-player(?![\w-])|#song-video|html5-|ytp-/;

const mirrorRule = (rule: CSSStyleRule, mode: Mode): string | null => {
  if (KEEP.test(rule.selectorText)) return null;
  const decls: string[] = [];
  const { style } = rule;
  for (let i = 0; i < style.length; i++) {
    const property = style[i];
    const value = style.getPropertyValue(property);
    if (!HAS_COLOR.test(value)) continue;
    const recolored = recolorValue(value, mode, property);
    if (recolored === value) continue;
    const important = style.getPropertyPriority(property) ? ' !important' : '';
    decls.push(`${property}:${recolored}${important}`);
  }
  return decls.length ? `${rule.selectorText}{${decls.join(';')}}` : null;
};

const mirrorRules = (rules: CSSRuleList, mode: Mode, out: string[]) => {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      const mirrored = mirrorRule(rule, mode);
      if (mirrored) out.push(mirrored);
    } else if (
      rule instanceof CSSMediaRule ||
      rule instanceof CSSSupportsRule
    ) {
      const inner: string[] = [];
      mirrorRules(rule.cssRules, mode, inner);
      if (inner.length) {
        const at = rule instanceof CSSMediaRule ? '@media' : '@supports';
        out.push(`${at} ${rule.conditionText}{${inner.join('\n')}}`);
      }
    } else if (rule instanceof CSSLayerBlockRule) {
      mirrorRules(rule.cssRules, mode, out);
    }
  }
};

/** Mirror rules for every readable stylesheet in the document. */
export const buildMirror = (mode: Mode) => {
  const out: string[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin (Google Fonts): no colors in there anyway
    }
    mirrorRules(rules, mode, out);
  }
  return out.join('\n');
};

/** Cheap signature of the document's stylesheets, to notice new ones. */
export const sheetsSignature = () => {
  let signature = '';
  for (const sheet of document.styleSheets) {
    try {
      signature += `${sheet.cssRules.length},`;
    } catch {
      signature += 'x,';
    }
  }
  return signature;
};
