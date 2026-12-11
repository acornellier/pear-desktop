import { createBackend } from '@/utils';

import {
  CLOSE,
  IS_MAXIMIZED,
  MAXIMIZED_CHANGED,
  MINIMIZE,
  TOGGLE_MAXIMIZE,
} from './constants';

export const backend = createBackend<{
  onMaximize: (() => void) | null;
  onUnmaximize: (() => void) | null;
}>({
  onMaximize: null,
  onUnmaximize: null,

  start({ ipc, window: win }) {
    ipc.handle(MINIMIZE, () => win.minimize());
    ipc.handle(TOGGLE_MAXIMIZE, () =>
      win.isMaximized() ? win.unmaximize() : win.maximize(),
    );
    ipc.handle(CLOSE, () => win.close());
    ipc.handle(IS_MAXIMIZED, () => win.isMaximized());

    this.onMaximize = () => ipc.send(MAXIMIZED_CHANGED, true);
    this.onUnmaximize = () => ipc.send(MAXIMIZED_CHANGED, false);
    win.on('maximize', this.onMaximize);
    win.on('unmaximize', this.onUnmaximize);
  },

  stop({ ipc, window: win }) {
    for (const channel of [MINIMIZE, TOGGLE_MAXIMIZE, CLOSE, IS_MAXIMIZED]) {
      ipc.removeHandler(channel);
    }
    if (this.onMaximize) win.off('maximize', this.onMaximize);
    if (this.onUnmaximize) win.off('unmaximize', this.onUnmaximize);
    this.onMaximize = this.onUnmaximize = null;
  },
});
