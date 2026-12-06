import {
  type MessageBus,
  type ProxyInterface,
  sessionBus,
  Variant,
} from '@jellybrick/dbus-next';
import { nativeTheme } from 'electron';

import { createBackend } from '@/utils';

import { DARK_CHANGED, IS_DARK } from './constants';

import type { DynamicThemeConfig } from './index';

const PORTAL = 'org.freedesktop.portal.Desktop';
const PORTAL_PATH = '/org/freedesktop/portal/desktop';
const SETTINGS = 'org.freedesktop.portal.Settings';
const APPEARANCE = 'org.freedesktop.appearance';

// org.freedesktop.appearance color-scheme: 0 no preference, 1 dark, 2 light.
type PortalSettings = ProxyInterface & {
  ReadOne(namespace: string, key: string): Promise<unknown>;
  Read(namespace: string, key: string): Promise<unknown>; // portal < v2
};

const isDarkScheme = (value: unknown) => Number(value) === 1;

const unwrap = (value: unknown): unknown =>
  value instanceof Variant ? unwrap((value as Variant).value) : value;

// The XDG portal is what Plasma's light/dark switch updates, and it signals
// changes. Electron's nativeTheme is the fallback off Linux or without a portal.
export const backend = createBackend<
  {
    dark: boolean;
    bus: MessageBus | null;
    onNativeTheme: (() => void) | null;
  },
  DynamicThemeConfig
>({
  dark: nativeTheme.shouldUseDarkColors,
  bus: null,
  onNativeTheme: null,

  async start({ ipc }) {
    const update = (dark: boolean) => {
      if (dark === this.dark) return;
      this.dark = dark;
      ipc.send(DARK_CHANGED, dark);
    };

    let ready: () => void;
    const readyPromise = new Promise<void>((resolve) => (ready = resolve));
    ipc.handle(IS_DARK, async () => {
      await readyPromise;
      return this.dark;
    });

    try {
      if (process.platform !== 'linux') throw new Error('no portal');
      this.bus = sessionBus();
      const object = await this.bus.getProxyObject(PORTAL, PORTAL_PATH);
      const settings = object.getInterface<PortalSettings>(SETTINGS);
      let value: unknown;
      try {
        value = await settings.ReadOne(APPEARANCE, 'color-scheme');
      } catch {
        value = await settings.Read(APPEARANCE, 'color-scheme'); // portal < v2
      }
      this.dark = isDarkScheme(unwrap(value));
      settings.on(
        'SettingChanged',
        (namespace: string, key: string, v: unknown) => {
          if (namespace === APPEARANCE && key === 'color-scheme') {
            update(isDarkScheme(unwrap(v)));
          }
        },
      );
    } catch (error) {
      console.warn('[dynamic-theme] no XDG portal, using nativeTheme:', error);
      this.bus?.disconnect();
      this.bus = null;
      this.dark = nativeTheme.shouldUseDarkColors;
      this.onNativeTheme = () => update(nativeTheme.shouldUseDarkColors);
      nativeTheme.on('updated', this.onNativeTheme);
    }
    ready!();
  },

  stop({ ipc }) {
    ipc.removeHandler(IS_DARK);
    this.bus?.disconnect();
    this.bus = null;
    if (this.onNativeTheme) nativeTheme.off('updated', this.onNativeTheme);
    this.onNativeTheme = null;
  },
});
