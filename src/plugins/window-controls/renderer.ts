import { createRenderer } from '@/utils';

import {
  CLOSE,
  IS_MAXIMIZED,
  MAXIMIZED_CHANGED,
  MINIMIZE,
  TOGGLE_MAXIMIZE,
} from './constants';

const ID = 'pear-window-controls';
const RIGHT_CONTENT = 'ytmusic-nav-bar .right-content';
const MAXIMIZED_ATTR = 'maximized';

const svg = (body: string) =>
  `<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">${body}</svg>`;

const ICONS = {
  minimize: svg('<path d="M1.5 6h9"/>'),
  maximize: svg('<rect x="1.5" y="1.5" width="9" height="9" rx="1"/>'),
  restore: svg(
    '<rect x="1.5" y="3.5" width="7" height="7" rx="1"/><path d="M3.5 3.5v-1a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1"/>',
  ),
  close: svg('<path d="M2 2l8 8M10 2l-8 8"/>'),
};

const button = (
  name: string,
  title: string,
  onClick: () => void,
  html: string,
) => {
  const el = document.createElement('button');
  el.className = `${ID}-${name}`;
  el.title = title;
  el.setAttribute('aria-label', title);
  el.innerHTML = html;
  // Don't take focus from the page (or keyboard shortcuts) on click.
  el.addEventListener('mousedown', (event) => event.preventDefault());
  el.addEventListener('click', onClick);
  return el;
};

// Minimize, maximize and close inside YouTube's top bar, for a window without
// a title bar (the plugin makes it frameless). Pear already makes the bar
// drag the window.
export const renderer = createRenderer<{
  controls: HTMLElement | null;
  maximizeButton: HTMLButtonElement | null;
  observer: MutationObserver | null;
}>({
  controls: null,
  maximizeButton: null,
  observer: null,

  async start({ ipc }) {
    const controls = document.createElement('div');
    controls.id = ID;

    const maximize = button(
      'maximize',
      'Maximize',
      () => ipc.invoke(TOGGLE_MAXIMIZE),
      ICONS.maximize,
    );
    controls.append(
      button('minimize', 'Minimize', () => ipc.invoke(MINIMIZE), ICONS.minimize),
      maximize,
      button('close', 'Close', () => ipc.invoke(CLOSE), ICONS.close),
    );
    this.controls = controls;
    this.maximizeButton = maximize;

    const setMaximized = (maximized: boolean) => {
      controls.toggleAttribute(MAXIMIZED_ATTR, maximized);
      maximize.innerHTML = maximized ? ICONS.restore : ICONS.maximize;
      maximize.title = maximized ? 'Restore' : 'Maximize';
      maximize.setAttribute('aria-label', maximize.title);
    };
    ipc.on(MAXIMIZED_CHANGED, setMaximized);
    setMaximized((await ipc.invoke(IS_MAXIMIZED)) as boolean);

    // The nav bar can appear after the renderer starts, and YouTube (or
    // another plugin) may add to it: keep the controls attached, and last.
    const attach = () => {
      const right = document.querySelector(RIGHT_CONTENT);
      if (right && right.lastElementChild !== controls) right.append(controls);
    };
    attach();
    this.observer = new MutationObserver(attach);
    this.observer.observe(document.body, { childList: true, subtree: true });
  },

  stop({ ipc }) {
    ipc.removeAllListeners(MAXIMIZED_CHANGED);
    this.observer?.disconnect();
    this.observer = null;
    this.controls?.remove();
    this.controls = null;
    this.maximizeButton = null;
  },
});
