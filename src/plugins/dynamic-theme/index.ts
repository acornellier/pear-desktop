import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import { backend } from './backend';
import { renderer } from './renderer';

export type DynamicThemeConfig = {
  enabled: boolean;
  /** 'system' follows the desktop's light/dark setting. */
  mode: 'system' | 'light' | 'dark';
  /** Take the accent color from the album art of the current song. */
  albumAccent: boolean;
};

export default createPlugin({
  name: () => t('plugins.dynamic-theme.name'),
  description: () => t('plugins.dynamic-theme.description'),
  restartNeeded: false,
  config: {
    enabled: true,
    mode: 'system',
    albumAccent: true,
  } satisfies DynamicThemeConfig as DynamicThemeConfig,

  menu: async ({ getConfig, setConfig }) => {
    const config = await getConfig();
    const modes = ['system', 'light', 'dark'] as const;
    return [
      {
        label: t('plugins.dynamic-theme.menu.mode.label'),
        submenu: modes.map((mode) => ({
          label: t(`plugins.dynamic-theme.menu.mode.${mode}`),
          type: 'radio',
          checked: config.mode === mode,
          click() {
            setConfig({ mode });
          },
        })),
      },
      {
        label: t('plugins.dynamic-theme.menu.album-accent'),
        type: 'checkbox',
        checked: config.albumAccent,
        click(item) {
          setConfig({ albumAccent: item.checked });
        },
      },
    ];
  },

  backend,
  renderer,
});
