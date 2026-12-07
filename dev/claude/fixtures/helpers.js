// Loaded into the page before every cdp.mjs command: window.pear.*
// Idempotent, so reloading it is harmless.
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const errors = (window.__pearErrors ??= []);
  if (!window.__pearErrorHook) {
    window.__pearErrorHook = true;
    addEventListener('error', (e) => errors.push(String(e.message)));
    addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  }

  const videoOf = (item) =>
    item.playlistPanelVideoRenderer ??
    item.playlistPanelVideoWrapperRenderer?.primaryRenderer
      ?.playlistPanelVideoRenderer;

  window.pear = {
    sleep,
    /** Page errors since the page loaded. */
    errors: () => errors,

    /** Waits for the app, then mutes and pauses it. */
    async ready() {
      for (let i = 0; i < 60; i++) {
        if (document.querySelector('ytmusic-guide-renderer #sections')) break;
        await sleep(250);
      }
      pear.silence();
      return {
        url: location.href,
        signedIn: !document.querySelector('a[href*="ServiceLogin"]'),
        width: innerWidth,
        sidebarVisible: pear.sidebarVisible(),
      };
    },

    /** Mute and pause: the test instance shouldn't make noise. */
    silence() {
      const video = document.querySelector('video');
      if (video) video.muted = true;
      document.querySelector('#movie_player')?.pauseVideo?.();
    },

    sidebarVisible() {
      const guide = document.querySelector('#guide-wrapper');
      return !!guide && guide.getBoundingClientRect().right > 0;
    },

    /** Opens the sidebar drawer when the window is too narrow to show it. */
    async showSidebar() {
      if (pear.sidebarVisible()) return true;
      document.querySelector('#guide-button')?.click();
      await sleep(600);
      return pear.sidebarVisible();
    },

    /** Public playlist ids linked from the current page (Home has many). */
    publicPlaylists() {
      return [
        ...new Set(
          [...document.querySelectorAll('a[href*="list="]')].map((a) =>
            new URL(a.href).searchParams.get('list'),
          ),
        ),
      ].filter((id) => id && !id.startsWith('RDAMVM'));
    },

    /** The queue as titles, the playing index and the player's state. */
    queue() {
      const state = document
        .querySelector('#queue')
        ?.queue.store.store.getState().queue;
      const player = document.querySelector('#movie_player');
      const items = state?.items ?? [];
      return {
        length: items.length,
        titles: items.slice(0, 5).map((it) => videoOf(it)?.title?.runs?.[0]?.text),
        selected: items.findIndex((it) => videoOf(it)?.selected),
        playing: player?.getVideoData?.().title,
        // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
        state: player?.getPlayerState?.(),
      };
    },

    /** The playlist section's rows in display order, with folders and depth. */
    sidebar() {
      const rows = [
        ...document.querySelectorAll('.pf-items > ytmusic-guide-entry-renderer'),
      ];
      return rows
        .sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0))
        .map((r) =>
          '  '.repeat(+r.style.getPropertyValue('--pf-depth') || 0) +
          (r.hasAttribute('pf-folder') ? '[F] ' : '') +
          r.querySelector('.title')?.textContent +
          (r.hasAttribute('pf-hidden') ? ' (hidden)' : ''),
        )
        .join('\n');
    },

    /** A row of the playlist section (as playlist-folders lays it out). */
    row: (title) =>
      [
        ...document.querySelectorAll('.pf-items > ytmusic-guide-entry-renderer'),
      ].find((r) => r.querySelector('.title')?.textContent === title),

    /**
     * Drags one sidebar row onto another with real DragEvents. `at` is where
     * on the target, 0 (top edge) to 1 (bottom). Returns the drop indicator
     * the target showed.
     */
    drag(from, to, at = 0.5) {
      const source = pear.row(from);
      const target = pear.row(to);
      if (!source || !target) throw new Error(`no row ${source ? to : from}`);
      target.scrollIntoView({ block: 'center' });
      const dataTransfer = new DataTransfer();
      const rect = target.getBoundingClientRect();
      const x = rect.left + 40;
      const y = rect.top + rect.height * at;
      const fire = (type, el, clientX = 0, clientY = 0) =>
        el.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            dataTransfer,
            clientX,
            clientY,
          }),
        );
      const inner = (el) => el.querySelector('tp-yt-paper-item') ?? el;
      fire('dragstart', inner(source));
      fire('dragover', inner(target), x, y);
      const indicator = target.getAttribute('pf-drop');
      fire('drop', inner(target), x, y);
      fire('dragend', source);
      return indicator;
    },

    /** Right-clicks a row; clicks the menu item `label` if given. */
    menu(title, label) {
      const row = pear.row(title);
      const rect = row.getBoundingClientRect();
      row.querySelector('.title').dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + 50,
          clientY: rect.top + 20,
        }),
      );
      const menu = document.querySelector('.pf-menu');
      const labels = [...(menu?.children ?? [])].map((c) =>
        c.tagName === 'HR' ? '---' : c.textContent,
      );
      if (label) {
        [...menu.querySelectorAll('button')]
          .find((b) => b.textContent === label)
          .click();
      }
      return labels.join(' | ');
    },

    /** Types into the focused input and presses Enter, in one go. */
    typeEnter(text) {
      const input = document.activeElement;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    },
  };
})();
