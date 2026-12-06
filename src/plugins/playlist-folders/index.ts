import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import { renderer } from './renderer';

import type { Folder } from './tree';

export type PlaylistFoldersConfig = {
  enabled: boolean;
  /** Root folders. Kept on this machine only: YouTube has no folders. */
  folders: Folder[];
};

const defaultConfig: PlaylistFoldersConfig = {
  enabled: true,
  folders: [],
};

export default createPlugin({
  name: () => t('plugins.playlist-folders.name'),
  description: () => t('plugins.playlist-folders.description'),
  restartNeeded: false,
  config: defaultConfig,

  renderer,
});
