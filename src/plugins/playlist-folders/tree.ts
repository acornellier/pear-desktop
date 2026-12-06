/**
 * The folder tree, kept in the plugin's config. Folders hold playlists (by
 * browse id, e.g. "VLPL...") and other folders, in the order the user set.
 * A playlist that is in no folder is "loose": it stays in YouTube's own order.
 */
export type Folder = {
  id: string;
  name: string;
  collapsed: boolean;
  children: Child[];
};
export type Child = string | Folder;

export type Ref = { kind: 'folder' | 'playlist'; id: string };
/** Where a drop lands, relative to the row under the pointer. */
export type Position = 'before' | 'after' | 'into';

export const isFolder = (child: Child): child is Folder =>
  typeof child !== 'string';

const matches = (child: Child, ref: Ref) =>
  isFolder(child)
    ? ref.kind === 'folder' && child.id === ref.id
    : ref.kind === 'playlist' && child === ref.id;

type Location = { list: Child[]; index: number; parent: Folder | null };

/** Finds a node. The root list holds only folders. */
export const locate = (root: Folder[], ref: Ref): Location | null => {
  const search = (list: Child[], parent: Folder | null): Location | null => {
    for (const [index, child] of list.entries()) {
      if (matches(child, ref)) return { list, index, parent };
      if (isFolder(child)) {
        const found = search(child.children, child);
        if (found) return found;
      }
    }
    return null;
  };
  return search(root, null);
};

export const findFolder = (root: Folder[], id: string): Folder | null => {
  const at = locate(root, { kind: 'folder', id });
  return at ? (at.list[at.index] as Folder) : null;
};

export const playlistIds = (list: Child[], into = new Set<string>()) => {
  for (const child of list) {
    if (isFolder(child)) playlistIds(child.children, into);
    else into.add(child);
  }
  return into;
};

/** Every folder, depth first, with its depth: for the "move to" menu. */
export const flatten = (
  list: Child[],
  depth = 0,
  out: { folder: Folder; depth: number }[] = [],
) => {
  for (const child of list) {
    if (!isFolder(child)) continue;
    out.push({ folder: child, depth });
    flatten(child.children, depth + 1, out);
  }
  return out;
};

const contains = (folder: Folder, ref: Ref): boolean =>
  folder.children.some(
    (child) => matches(child, ref) || (isFolder(child) && contains(child, ref)),
  );

const clone = (root: Folder[]): Folder[] => structuredClone(root);

/** Puts a node into `parent` (null: the root) at `index`. */
const insert = (
  root: Folder[],
  node: Child,
  parent: Folder | null,
  index: number,
) => {
  // A playlist at the root is simply loose: it leaves the tree.
  if (!parent && !isFolder(node)) return;
  const list = parent ? parent.children : (root as Child[]);
  list.splice(Math.max(0, Math.min(index, list.length)), 0, node);
};

/**
 * Moves `drag` next to or into `target`. A target that is not in the tree
 * (a loose playlist) sends the dragged node to the root. Returns the new tree,
 * or null when the move is impossible (a folder into itself).
 */
export const move = (
  current: Folder[],
  drag: Ref,
  target: Ref,
  position: Position,
  expanded: (folder: Folder) => boolean,
): Folder[] | null => {
  if (drag.kind === target.kind && drag.id === target.id) return null;
  const root = clone(current);

  let node: Child = drag.id;
  if (drag.kind === 'folder') {
    const folder = findFolder(root, drag.id);
    if (!folder || contains(folder, target)) return null;
    node = folder;
  }
  const from = locate(root, drag);
  if (from) from.list.splice(from.index, 1);

  const to = locate(root, target);
  if (!to) {
    // Dropped on a loose playlist: folders go to the end of the root.
    insert(root, node, null, root.length);
    return root;
  }
  const targetNode = to.list[to.index];
  if (isFolder(targetNode)) {
    // Dropping just under an open folder's header puts it first inside.
    if (position === 'into' || (position === 'after' && expanded(targetNode))) {
      insert(root, node, targetNode, 0);
      return root;
    }
  }
  insert(root, node, to.parent, to.index + (position === 'after' ? 1 : 0));
  return root;
};

/** Puts a node at the start of a folder, or makes a playlist loose. */
export const moveInto = (
  current: Folder[],
  drag: Ref,
  folderId: string | null,
): Folder[] | null => {
  const root = clone(current);
  let node: Child = drag.id;
  if (drag.kind === 'folder') {
    const folder = findFolder(root, drag.id);
    if (!folder) return null;
    if (
      folderId &&
      (folder.id === folderId ||
        contains(folder, { kind: 'folder', id: folderId }))
    )
      return null;
    node = folder;
  }
  const from = locate(root, drag);
  if (from) from.list.splice(from.index, 1);
  const parent = folderId ? findFolder(root, folderId) : null;
  insert(root, node, parent, parent ? parent.children.length : 0);
  return root;
};

export const addFolder = (
  current: Folder[],
  folder: Folder,
  parentId: string | null,
): Folder[] => {
  const root = clone(current);
  const parent = parentId ? findFolder(root, parentId) : null;
  insert(root, folder, parent, 0);
  return root;
};

/** Deletes a folder; what it held moves up to where the folder was. */
export const removeFolder = (current: Folder[], id: string): Folder[] => {
  const root = clone(current);
  const at = locate(root, { kind: 'folder', id });
  if (!at) return root;
  const folder = at.list[at.index] as Folder;
  const kept = at.parent ? folder.children : folder.children.filter(isFolder);
  at.list.splice(at.index, 1, ...kept);
  return root;
};

export const updateFolder = (
  current: Folder[],
  id: string,
  change: Partial<Omit<Folder, 'id' | 'children'>>,
): Folder[] => {
  const root = clone(current);
  const folder = findFolder(root, id);
  if (folder) Object.assign(folder, change);
  return root;
};
