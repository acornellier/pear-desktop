import { t } from '@/i18n';
import { createRenderer } from '@/utils';

import { playPlaylists } from './play';
import style from './style.css?inline';
import {
  addFolder,
  findFolder,
  flatten,
  isFolder,
  locate,
  move,
  moveInto,
  playlistIds,
  removeFolder,
  updateFolder,
  type Child,
  type Folder,
  type Position,
  type Ref,
  type Tree,
} from './tree';

import type { PlaylistFoldersConfig } from './index';

/*
 * Folders are drawn in YouTube's own sidebar section. Each folder row is a real
 * ytmusic-guide-entry-renderer given folder data, so it looks and hovers like
 * the playlists around it. YouTube's playlist rows are never moved in the DOM:
 * the list becomes a flex column and each row gets a CSS `order`, an indent
 * and, inside a collapsed folder, `display: none`. That leaves YouTube free to
 * re-render its rows, which it does whenever the library changes.
 */

const ENTRY = 'ytmusic-guide-entry-renderer';
const FOLDER_ATTR = 'pf-folder';
const PLAYLIST_ATTR = 'pf-playlist';
const COLLAPSED_ATTR = 'pf-collapsed';
const HIDDEN_ATTR = 'pf-hidden';
const DROP_ATTR = 'pf-drop';
const DEPTH_VAR = '--pf-depth';
const ROW_CLASS = 'pf-row';
const RESCAN_MS = 1000;

const PLAY_ICON =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.8-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z"/></svg>';
const FOLDER_PLUS_ICON =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M20 6h-8l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2Zm-1 8h-3v3h-2v-3h-3v-2h3V9h2v3h3v2Z"/></svg>';

type Runs = { runs: { text: string }[] };
type EntryData = {
  navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
  entryData?: { guideEntryData?: { guideEntryId?: string } };
  formattedTitle?: Runs;
  formattedSubtitle?: Runs;
  accessibility?: { accessibilityData: { label: string } };
  subtitleBadges?: {
    musicInlineBadgeRenderer?: { icon?: { iconType?: string } };
  }[];
};
type Entry = HTMLElement & { data?: EntryData };

type MenuItem =
  | { label: string; action: () => void; indent?: number; disabled?: boolean }
  | { heading: string }
  | 'separator';

const playlistId = (data?: EntryData) => {
  const browseId = data?.navigationEndpoint?.browseEndpoint?.browseId;
  if (browseId) return browseId;
  const entryId = data?.entryData?.guideEntryData?.guideEntryId;
  return entryId ? `VL${entryId}` : null;
};

/** Rows the user pinned in YouTube (Liked Music is, by default) stay on top. */
const isPinned = (data?: EntryData) =>
  data?.subtitleBadges?.some(
    (badge) => badge.musicInlineBadgeRenderer?.icon?.iconType === 'KEEP',
  ) ?? false;

const setAttr = (el: Element, name: string, value: string | null) => {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
};

const setStyle = (el: HTMLElement, name: string, value: string) => {
  if (el.style.getPropertyValue(name) !== value) {
    if (value) el.style.setProperty(name, value);
    else el.style.removeProperty(name);
  }
};

/**
 * The sidebar section with "New playlist" and the playlists under it. Signed
 * out, a "Sign in" section has a button too, but no playlists.
 */
const findSection = () =>
  [
    ...document.querySelectorAll<HTMLElement>('ytmusic-guide-section-renderer'),
  ].find(
    (section) =>
      section.querySelector(':scope > #buttons yt-button-renderer') &&
      [
        ...section.querySelectorAll<Entry>(
          `:scope > #items > ${ENTRY}:not([${FOLDER_ATTR}])`,
        ),
      ].some((entry) => playlistId(entry.data)?.startsWith('VL')),
  ) ?? null;

const subtitle = (folder: Folder, present: Set<string>) => {
  const folders = folder.children.filter(isFolder).length;
  const playlists = folder.children.filter(
    (child) => !isFolder(child) && present.has(child),
  ).length;
  const parts = [];
  if (folders)
    parts.push(t('plugins.playlist-folders.folders', { count: folders }));
  if (playlists)
    parts.push(t('plugins.playlist-folders.playlists', { count: playlists }));
  return parts.length ? parts.join(', ') : t('plugins.playlist-folders.empty');
};

export const renderer = createRenderer<
  {
    folders: Tree;
    /** Playlists not in the tree, in the order the sidebar shows them. */
    unplaced: string[];
    /** Trees saved but not yet echoed back by onConfigChange. */
    echoes: string[];
    save: (folders: Tree) => void;
    section: HTMLElement | null;
    items: HTMLElement | null;
    rows: Map<string, Entry>;
    observer: MutationObserver | null;
    listeners: AbortController | null;
    timer: ReturnType<typeof setInterval> | null;
    frame: number;
    sheet: CSSStyleSheet | null;
    drag: Ref | null;
    dropRow: HTMLElement | null;
    menu: { el: HTMLElement; close: AbortController } | null;
    attach(): void;
    schedule(): void;
    reconcile(): void;
    folderRow(folder: Folder, present: Set<string>): Entry;
    refOf(row: Element): Ref | null;
    dropPosition(row: HTMLElement, ref: Ref, event: DragEvent): Position;
    clearDrop(): void;
    onDragStart(event: DragEvent): void;
    onDragOver(event: DragEvent): void;
    onDrop(event: DragEvent): void;
    onContextMenu(event: MouseEvent): void;
    toggle(id: string): void;
    newFolder(parentId: string | null, playlist?: string): void;
    play(id: string, shuffle: boolean): void;
    rename(id: string): void;
    openMenu(x: number, y: number, items: MenuItem[]): void;
    closeMenu(): void;
    cleanup(): void;
  },
  PlaylistFoldersConfig
>({
  folders: [],
  unplaced: [],
  echoes: [],
  save: () => {},
  section: null,
  items: null,
  rows: new Map(),
  observer: null,
  listeners: null,
  timer: null,
  frame: 0,
  sheet: null,
  drag: null,
  dropRow: null,
  menu: null,

  async start({ getConfig, setConfig }) {
    this.folders = (await getConfig()).folders ?? [];
    this.save = (folders) => {
      this.folders = folders;
      // Every save comes back through onConfigChange a moment later, maybe
      // after a newer change: that echo must not undo the newer one.
      this.echoes.push(JSON.stringify(folders));
      if (this.echoes.length > 50) this.echoes.shift();
      setConfig({ folders })?.catch((error: unknown) =>
        console.error('[playlist-folders]', error),
      );
      this.reconcile();
    };

    this.sheet = new CSSStyleSheet();
    this.sheet.replaceSync(style);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.sheet];

    this.attach();
    // YouTube builds the sidebar late, and may replace it.
    this.timer = setInterval(() => {
      const section = findSection();
      if (
        section !== this.section ||
        (section && section.querySelector(':scope > #items') !== this.items)
      ) {
        this.attach();
      }
    }, RESCAN_MS);
  },

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.cleanup();
    if (this.sheet) {
      const sheet = this.sheet;
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (s) => s !== sheet,
      );
      this.sheet = null;
    }
  },

  onConfigChange(config) {
    const folders = config.folders ?? [];
    const json = JSON.stringify(folders);
    const echo = this.echoes.indexOf(json);
    if (echo >= 0) {
      this.echoes.splice(0, echo + 1);
      return;
    }
    if (json === JSON.stringify(this.folders)) return;
    this.folders = folders;
    this.reconcile();
  },

  /** Undoes everything done to the current section. */
  cleanup() {
    this.closeMenu();
    this.observer?.disconnect();
    this.observer = null;
    this.listeners?.abort();
    this.listeners = null;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    for (const row of this.rows.values()) row.remove();
    this.rows.clear();
    const section = this.section;
    if (section) {
      section.querySelector('.pf-new-folder')?.remove();
      section.querySelector('.pf-buttons')?.classList.remove('pf-buttons');
      for (const row of section.querySelectorAll<HTMLElement>(
        `.${ROW_CLASS}`,
      )) {
        row.classList.remove(ROW_CLASS, 'pf-dragging');
        row.draggable = false;
        for (const attr of [PLAYLIST_ATTR, HIDDEN_ATTR, DROP_ATTR])
          row.removeAttribute(attr);
        row.style.removeProperty('order');
        row.style.removeProperty(DEPTH_VAR);
      }
    }
    this.items?.classList.remove('pf-items');
    this.section = null;
    this.items = null;
  },

  attach() {
    this.cleanup();
    const section = findSection();
    const items = section?.querySelector<HTMLElement>(':scope > #items');
    if (!section || !items) return;
    this.section = section;
    this.items = items;
    items.classList.add('pf-items');

    // Every YouTube re-render shows up as a change to the rows' contents.
    this.observer = new MutationObserver(() => this.schedule());
    this.observer.observe(items, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    this.listeners = new AbortController();
    const options = { signal: this.listeners.signal };
    // Capture, so a folder's click never reaches YouTube's navigation.
    section.addEventListener(
      'click',
      (event) => {
        const target = event.target as Element;
        const row = target.closest(`[${FOLDER_ATTR}]`);
        if (!row || target.closest('.pf-rename')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const id = row.getAttribute(FOLDER_ATTR)!;
        if (target.closest('.pf-play')) this.play(id, false);
        else this.toggle(id);
      },
      { ...options, capture: true },
    );
    section.addEventListener(
      'keydown',
      (event) => {
        const target = event.target as Element;
        const row = target.closest(`[${FOLDER_ATTR}]`);
        if (!row || target.closest('.pf-rename, .pf-play')) return;
        const id = row.getAttribute(FOLDER_ATTR)!;
        if (event.key === 'Enter' || event.key === ' ') this.toggle(id);
        else if (event.key === 'F2') this.rename(id);
        else return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      { ...options, capture: true },
    );
    section.addEventListener(
      'contextmenu',
      (event) => this.onContextMenu(event),
      options,
    );
    section.addEventListener(
      'dragstart',
      (event) => this.onDragStart(event),
      options,
    );
    section.addEventListener(
      'dragover',
      (event) => this.onDragOver(event),
      options,
    );
    section.addEventListener('drop', (event) => this.onDrop(event), options);
    section.addEventListener(
      'dragleave',
      (event) => {
        if (!section.contains(event.relatedTarget as Node)) this.clearDrop();
      },
      options,
    );
    section.addEventListener(
      'dragend',
      () => {
        section.querySelector('.pf-dragging')?.classList.remove('pf-dragging');
        this.drag = null;
        this.clearDrop();
      },
      options,
    );

    const buttons = section.querySelector<HTMLElement>(':scope > #buttons');
    if (buttons) {
      const button = document.createElement('button');
      button.className =
        'pf-new-folder ytSpecButtonShapeNextHost ytSpecButtonShapeNextTonal ytSpecButtonShapeNextMono ytSpecButtonShapeNextSizeM';
      const label = t('plugins.playlist-folders.new-folder');
      button.title = label;
      button.setAttribute('aria-label', label);
      button.innerHTML = FOLDER_PLUS_ICON;
      button.addEventListener('click', () => this.newFolder(null));
      buttons.classList.add('pf-buttons');
      buttons.append(button);
    }

    this.reconcile();
  },

  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.reconcile();
    });
  },

  /** Lays the rows out from the folder tree. Cheap, and safe to repeat. */
  reconcile() {
    const items = this.items;
    if (!items?.isConnected) return;

    const natives: Entry[] = [];
    const byId = new Map<string, Entry>();
    for (const el of items.children) {
      if (el.localName !== ENTRY || el.hasAttribute(FOLDER_ATTR)) continue;
      const entry = el as Entry;
      natives.push(entry);
      const id = playlistId(entry.data);
      setAttr(entry, PLAYLIST_ATTR, id);
      entry.classList.add(ROW_CLASS);
      if (!entry.draggable) entry.draggable = true;
      if (id) byId.set(id, entry);
    }
    const present = new Set(byId.keys());
    const placed = playlistIds(this.folders);

    let order = 0;
    const place = (el: HTMLElement, depth: number, hidden: boolean) => {
      setStyle(el, 'order', String(order++));
      setStyle(el, DEPTH_VAR, depth ? String(depth) : '');
      setAttr(el, HIDDEN_ATTR, hidden ? '' : null);
    };

    // Unplaced playlists first, pinned ones (Liked Music) at the very top.
    const unplaced = natives.filter((el) => {
      const id = el.getAttribute(PLAYLIST_ATTR);
      return !(id && placed.has(id));
    });
    unplaced.sort(
      (a, b) => Number(isPinned(b.data)) - Number(isPinned(a.data)),
    );
    for (const el of unplaced) place(el, 0, false);
    this.unplaced = unplaced
      .map((el) => el.getAttribute(PLAYLIST_ATTR))
      .filter((id): id is string => !!id);

    const used = new Set<string>();
    const walk = (list: Child[], depth: number, hidden: boolean) => {
      for (const child of list) {
        if (isFolder(child)) {
          used.add(child.id);
          place(this.folderRow(child, present), depth, hidden);
          walk(child.children, depth + 1, hidden || child.collapsed);
        } else {
          const el = byId.get(child);
          if (el) place(el, depth, hidden);
        }
      }
    };
    walk(this.folders, 0, false);

    for (const [id, row] of this.rows) {
      if (used.has(id)) continue;
      row.remove();
      this.rows.delete(id);
    }
  },

  folderRow(folder, present) {
    let row = this.rows.get(folder.id);
    if (!row || row.parentElement !== this.items) {
      row?.remove();
      row = document.createElement(ENTRY);
      row.className = `style-scope ytmusic-guide-section-renderer ${ROW_CLASS}`;
      row.setAttribute(FOLDER_ATTR, folder.id);
      row.draggable = true;
      this.items!.append(row);
      this.rows.set(folder.id, row);
    }
    const text = subtitle(folder, present);
    const key = `${folder.name}\n${text}`;
    if (row.dataset.pfKey !== key) {
      row.dataset.pfKey = key;
      row.data = {
        formattedTitle: { runs: [{ text: folder.name }] },
        formattedSubtitle: { runs: [{ text }] },
        accessibility: { accessibilityData: { label: folder.name } },
      };
    }
    setAttr(row, COLLAPSED_ATTR, folder.collapsed ? '' : null);
    if (!row.querySelector(':scope > .pf-play')) {
      const play = document.createElement('button');
      play.className = 'pf-play';
      play.draggable = false;
      play.innerHTML = PLAY_ICON;
      row.append(play);
    }
    const play = row.querySelector<HTMLElement>(':scope > .pf-play')!;
    const label = t('plugins.playlist-folders.menu.play-named', {
      name: folder.name,
    });
    setAttr(play, 'title', label);
    setAttr(play, 'aria-label', label);
    const item = row.querySelector('tp-yt-paper-item');
    if (item) {
      setAttr(item, 'role', 'button');
      setAttr(item, 'aria-expanded', String(!folder.collapsed));
    }
    return row;
  },

  refOf(row) {
    const folder = row.getAttribute(FOLDER_ATTR);
    if (folder) return { kind: 'folder', id: folder };
    const playlist = row.getAttribute(PLAYLIST_ATTR);
    return playlist ? { kind: 'playlist', id: playlist } : null;
  },

  dropPosition(row, ref, event) {
    const rect = row.getBoundingClientRect();
    const y = (event.clientY - rect.top) / rect.height;
    if (ref.kind === 'playlist') return y < 0.5 ? 'before' : 'after';
    if (y < 0.25) return 'before';
    return y > 0.75 ? 'after' : 'into';
  },

  clearDrop() {
    this.dropRow?.removeAttribute(DROP_ATTR);
    this.dropRow = null;
  },

  onDragStart(event) {
    const row = (event.target as Element).closest?.<HTMLElement>(
      `.${ROW_CLASS}`,
    );
    const ref = row && this.refOf(row);
    if (!row || !ref || !event.dataTransfer) return;
    this.closeMenu();
    this.drag = ref;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(
      'text/plain',
      (row as Entry).data?.formattedTitle?.runs[0]?.text ?? '',
    );
    row.classList.add('pf-dragging');
  },

  onDragOver(event) {
    if (!this.drag) return;
    const row = (event.target as Element).closest?.<HTMLElement>(
      `.${ROW_CLASS}`,
    );
    const ref = row && this.refOf(row);
    if (
      !row ||
      !ref ||
      (ref.kind === this.drag.kind && ref.id === this.drag.id)
    ) {
      this.clearDrop();
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const position = this.dropPosition(row, ref, event);
    if (this.dropRow !== row) this.clearDrop();
    this.dropRow = row;
    setAttr(row, DROP_ATTR, position);
  },

  onDrop(event) {
    const drag = this.drag;
    const row = this.dropRow;
    this.clearDrop();
    const ref = row && this.refOf(row);
    if (!drag || !row || !ref) return;
    event.preventDefault();
    const position = this.dropPosition(row, ref, event);
    const next = move(this.folders, drag, ref, position, this.unplaced);
    if (!next) return;
    // Open a closed folder that something was dropped into.
    const into =
      ref.kind === 'folder' && position === 'into'
        ? updateFolder(next, ref.id, { collapsed: false })
        : next;
    this.save(into);
  },

  onContextMenu(event) {
    const row = (event.target as Element).closest?.<HTMLElement>(
      `.${ROW_CLASS}`,
    );
    const ref = row && this.refOf(row);
    if (!ref) return;
    event.preventDefault();
    const at = locate(this.folders, ref);
    const parentId = at?.parent?.id ?? null;
    const items: MenuItem[] = [];

    if (ref.kind === 'folder') {
      items.push(
        {
          label: t('plugins.playlist-folders.menu.play'),
          action: () => this.play(ref.id, false),
        },
        {
          label: t('plugins.playlist-folders.menu.shuffle'),
          action: () => this.play(ref.id, true),
        },
        'separator',
        {
          label: t('plugins.playlist-folders.menu.rename'),
          action: () => this.rename(ref.id),
        },
        {
          label: t('plugins.playlist-folders.menu.new-subfolder'),
          action: () => this.newFolder(ref.id),
        },
      );
    } else {
      items.push({
        label: t('plugins.playlist-folders.menu.new-folder-with'),
        action: () => this.newFolder(parentId, ref.id),
      });
    }

    const targets = flatten(this.folders);
    const moving =
      ref.kind === 'folder' ? findFolder(this.folders, ref.id) : null;
    const inside = new Set(
      moving ? flatten([moving]).map((f) => f.folder.id) : [],
    );
    if (targets.some(({ folder }) => !inside.has(folder.id))) {
      items.push('separator', {
        heading: t('plugins.playlist-folders.menu.move-to'),
      });
      for (const { folder, depth } of targets) {
        if (inside.has(folder.id)) continue;
        items.push({
          label: folder.name,
          indent: depth,
          disabled: folder.id === parentId,
          action: () => {
            const next = moveInto(this.folders, ref, folder.id);
            if (next) this.save(next);
          },
        });
      }
    }
    if (parentId) {
      items.push('separator', {
        label: t(
          ref.kind === 'folder'
            ? 'plugins.playlist-folders.menu.move-to-top'
            : 'plugins.playlist-folders.menu.remove-from-folder',
        ),
        action: () => {
          const next = moveInto(this.folders, ref, null);
          if (next) this.save(next);
        },
      });
    }
    if (ref.kind === 'folder') {
      items.push('separator', {
        label: t('plugins.playlist-folders.menu.delete'),
        action: () => this.save(removeFolder(this.folders, ref.id)),
      });
    }
    this.openMenu(event.clientX, event.clientY, items);
  },

  toggle(id) {
    const folder = findFolder(this.folders, id);
    if (folder)
      this.save(
        updateFolder(this.folders, id, { collapsed: !folder.collapsed }),
      );
  },

  newFolder(parentId, playlist) {
    const folder: Folder = {
      id: crypto.randomUUID(),
      name: t('plugins.playlist-folders.default-name'),
      collapsed: false,
      children: [],
    };
    let tree = this.folders;
    if (parentId) tree = updateFolder(tree, parentId, { collapsed: false });
    tree = addFolder(tree, folder, parentId, this.unplaced);
    if (playlist) {
      tree =
        moveInto(tree, { kind: 'playlist', id: playlist }, folder.id) ?? tree;
    }
    this.save(tree);
    this.rename(folder.id);
  },

  play(id, shuffle) {
    const folder = findFolder(this.folders, id);
    if (!folder) return;
    const row = this.rows.get(id);
    row?.setAttribute('pf-loading', '');
    playPlaylists([...playlistIds(folder.children)], {
      shuffle,
      title: folder.name,
    })
      .catch((error: unknown) => console.error('[playlist-folders]', error))
      .finally(() => row?.removeAttribute('pf-loading'));
  },

  rename(id) {
    const row = this.rows.get(id);
    const folder = findFolder(this.folders, id);
    if (!row || !folder || row.querySelector('.pf-rename')) return;
    const input = document.createElement('input');
    input.className = 'pf-rename';
    input.value = folder.name;
    input.setAttribute('aria-label', t('plugins.playlist-folders.menu.rename'));
    row.draggable = false;
    row.append(input);
    row.scrollIntoView({ block: 'nearest' });
    input.focus();
    input.select();

    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      input.remove();
      row.draggable = true;
      const current = findFolder(this.folders, id);
      if (commit && current && name && name !== current.name) {
        this.save(updateFolder(this.folders, id, { name }));
      }
    };
    // Keep typing away from YouTube's keyboard shortcuts.
    for (const type of ['keydown', 'keypress', 'keyup'] as const) {
      input.addEventListener(type, (event) => {
        event.stopPropagation();
        if (type !== 'keydown') return;
        if (event.key === 'Enter') finish(true);
        else if (event.key === 'Escape') finish(false);
      });
    }
    input.addEventListener('blur', () => finish(true));
  },

  openMenu(x, y, items) {
    this.closeMenu();
    const el = document.createElement('div');
    el.className = 'pf-menu';
    el.setAttribute('role', 'menu');
    const close = new AbortController();
    for (const item of items) {
      if (item === 'separator') {
        el.append(document.createElement('hr'));
      } else if ('heading' in item) {
        const heading = document.createElement('div');
        heading.className = 'pf-heading';
        heading.textContent = item.heading;
        el.append(heading);
      } else {
        const button = document.createElement('button');
        button.setAttribute('role', 'menuitem');
        button.textContent = item.label;
        button.disabled = item.disabled ?? false;
        if (item.indent)
          button.style.setProperty('--pf-indent', String(item.indent));
        button.addEventListener('click', () => {
          this.closeMenu();
          item.action();
        });
        el.append(button);
      }
    }
    document.body.append(el);
    const rect = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - rect.width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, innerHeight - rect.height - 8))}px`;
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();

    const { signal } = close;
    const dismiss = () => this.closeMenu();
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!el.contains(event.target as Node)) dismiss();
      },
      { capture: true, signal },
    );
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          dismiss();
          return;
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        event.stopPropagation();
        const buttons = [
          ...el.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
        ];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        buttons.at((at + step) % buttons.length)?.focus();
      },
      { capture: true, signal },
    );
    window.addEventListener('blur', dismiss, { signal });
    window.addEventListener('resize', dismiss, { signal });
    document.addEventListener(
      'wheel',
      (event) => {
        if (!el.contains(event.target as Node)) dismiss();
      },
      { capture: true, signal },
    );
    this.menu = { el, close };
  },

  closeMenu() {
    if (!this.menu) return;
    this.menu.close.abort();
    this.menu.el.remove();
    this.menu = null;
  },
});
