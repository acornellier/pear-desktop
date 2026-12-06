import { createRenderer } from '@/utils';

import { accentFromImage, DEFAULT_ACCENT, type Accent } from './accent';
import { DARK_CHANGED, IS_DARK } from './constants';
import {
  accentColor,
  buildMirror,
  type Mode,
  sheetsSignature,
  VAR_CHROMA,
  VAR_HUE,
  VAR_TINT,
} from './recolor';
import base from './style.css?inline';

import type { DynamicThemeConfig } from './index';
import type { MusicPlayer } from '@/types/music-player';
import type { VideoDataChanged } from '@/types/video-data-changed';

type VideoDataEvent = CustomEvent<VideoDataChanged>;

const MODE_ATTR = 'dt-mode';
const LOGO_SELECTOR = 'ytmusic-logo img.logo';
// The wordmark's text color on a light background.
const LOGO_TEXT_LIGHT = '#1f1f1f';
const RESCAN_MS = 2000;

// Registered so the accent can transition between songs instead of jumping.
const registerVars = () => {
  const vars: [string, string][] = [
    [VAR_HUE, String(DEFAULT_ACCENT.hue)],
    [VAR_CHROMA, String(DEFAULT_ACCENT.chroma)],
    [VAR_TINT, '1'],
  ];
  for (const [name, initialValue] of vars) {
    try {
      CSS.registerProperty({
        name,
        syntax: '<number>',
        inherits: true,
        initialValue,
      });
    } catch {
      // Already registered: the plugin was stopped and started again.
    }
  }
};

export const renderer = createRenderer<
  {
    config: DynamicThemeConfig | null;
    systemDark: boolean;
    mode: Mode | null;
    hue: number;
    sheet: CSSStyleSheet | null;
    lightLogo: string;
    signature: string;
    timer: ReturnType<typeof setInterval> | null;
    onVideoData: ((event: VideoDataEvent) => void) | null;
    apply(): void;
    rebuild(): void;
    setAccent(accent: Accent): void;
  },
  DynamicThemeConfig
>({
  config: null,
  systemDark: true,
  mode: null,
  hue: DEFAULT_ACCENT.hue,
  sheet: null,
  lightLogo: '',
  signature: '',
  timer: null,
  onVideoData: null,

  async start({ getConfig, ipc }) {
    registerVars();
    this.config = await getConfig();
    this.sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.sheet];
    this.setAccent(DEFAULT_ACCENT);

    ipc.on(DARK_CHANGED, (dark: boolean) => {
      this.systemDark = dark;
      this.apply();
    });
    this.systemDark = (await ipc.invoke(IS_DARK)) as boolean;
    this.apply();

    // YouTube only ships a logo for dark backgrounds: white "Music" text. For
    // light mode, recolor the text and leave the red icon alone.
    const logoUrl =
      document.querySelector<HTMLImageElement>(LOGO_SELECTOR)?.src;
    if (logoUrl) {
      fetch(logoUrl)
        .then((response) => response.text())
        .then((svg) => {
          const recolored = svg.replace(
            '<g fill="#fff">',
            `<g fill="${LOGO_TEXT_LIGHT}">`,
          );
          if (recolored === svg) return;
          this.lightLogo = `data:image/svg+xml,${encodeURIComponent(recolored)}`;
          this.rebuild();
        })
        .catch((error) => console.warn('[dynamic-theme] logo:', error));
    }

    // YouTube Music adds stylesheets as new components first appear.
    this.timer = setInterval(() => {
      if (sheetsSignature() !== this.signature) this.rebuild();
    }, RESCAN_MS);
  },

  stop({ ipc }) {
    ipc.removeAllListeners(DARK_CHANGED);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.onVideoData) {
      document.removeEventListener('videodatachange', this.onVideoData);
    }
    this.onVideoData = null;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => sheet !== this.sheet,
    );
    this.sheet = null;
    this.mode = null;
    document.documentElement.removeAttribute(MODE_ATTR);
    for (const name of [VAR_HUE, VAR_CHROMA, VAR_TINT]) {
      document.documentElement.style.removeProperty(name);
    }
  },

  onConfigChange(config) {
    const albumAccentChanged = config.albumAccent !== this.config?.albumAccent;
    this.config = config;
    if (albumAccentChanged && !config.albumAccent)
      this.setAccent(DEFAULT_ACCENT);
    this.apply();
  },

  onPlayerApiReady(api: MusicPlayer) {
    let latest = '';
    this.onVideoData = (event: VideoDataEvent) => {
      if (event.detail.name !== 'dataloaded' || !this.config?.albumAccent)
        return;
      const thumbnails =
        api.getPlayerResponse()?.videoDetails?.thumbnail?.thumbnails;
      // The smallest is plenty for a color, and loads fastest.
      const url = thumbnails?.at(0)?.url;
      if (!url) return;
      latest = url;
      accentFromImage(url)
        .then((accent) => {
          if (latest === url) this.setAccent(accent ?? DEFAULT_ACCENT);
        })
        .catch((error) => console.warn('[dynamic-theme]', error));
    };
    document.addEventListener('videodatachange', this.onVideoData);
  },

  /** Picks the mode from the config and the system, and rebuilds if it changed. */
  apply() {
    const wanted = this.config?.mode ?? 'system';
    const mode: Mode =
      wanted === 'system' ? (this.systemDark ? 'dark' : 'light') : wanted;
    if (mode === this.mode) return;
    this.mode = mode;
    document.documentElement.setAttribute(MODE_ATTR, mode);
    this.rebuild();
  },

  rebuild() {
    if (!this.sheet || !this.mode) return;
    this.signature = sheetsSignature();
    // Text on an accent background: white on the darker light-mode accent,
    // near-black on the lighter dark-mode one.
    const onAccent =
      this.mode === 'light' ? '#fff' : `oklch(0.18 0.03 var(${VAR_HUE}))`;
    const root = `:root{--dt-accent:${accentColor(this.mode)};--dt-accent-soft:${accentColor(this.mode, 0.18)};--dt-on-accent:${onAccent}}`;
    const logo =
      this.mode === 'light' && this.lightLogo
        ? `${LOGO_SELECTOR}{content:url("${this.lightLogo}")}`
        : '';
    this.sheet.replaceSync(
      `${buildMirror(this.mode)}\n${root}\n${logo}\n${base}`,
    );
  },

  setAccent({ hue, chroma }) {
    // Take the short way round the color wheel when the accent transitions.
    let next = hue;
    while (next - this.hue > 180) next -= 360;
    while (this.hue - next > 180) next += 360;
    this.hue = next;
    const style = document.documentElement.style;
    style.setProperty(VAR_HUE, String(next));
    style.setProperty(VAR_CHROMA, String(chroma));
  },
});
