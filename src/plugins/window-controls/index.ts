import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import { backend } from './backend';
import { renderer } from './renderer';
import style from './style.css?inline';

export default createPlugin({
  name: () => t('plugins.window-controls.name'),
  description: () => t('plugins.window-controls.description'),
  // The window is made frameless when it is created (src/index.ts).
  restartNeeded: true,
  config: { enabled: true },
  stylesheets: [style],
  backend,
  renderer,
});
