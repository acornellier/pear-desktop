/**
 * The sidebar layout, kept in the plugin's config: folders and playlists (by
 * browse id, e.g. "VLPL...") in the order the user set, folders nesting.
 * A playlist the user never placed is "unplaced": the sidebar shows those
 * first, in YouTube's order, so a new playlist turns up at the top. The first
 * time something is placed among them, they all join the tree as they stand.
 */
export type Folder = {
  id: string;
  name: string;
  collapsed: boolean;
  children: Child[];
};
export type Child = string | Folder;
export type Tree = Child[];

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

export const locate = (root: Tree, ref: Ref): Location | null => {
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

export const findFolder = (root: Tree, id: string): Folder | null => {
  const at = locate(root, { kind: 'folder', id });
  return at ? (at.list[at.index] as Folder) : null;
};

/** Playlist ids in display order, nested folders included. */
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

/** A copy of the tree with the unplaced playlists placed first. */
const placeAll = (root: Tree, unplaced: string[], skip?: Ref): Tree => [
  ...unplaced.filter((id) => !(skip?.kind === 'playlist' && skip.id === id)),
  ...structuredClone(root),
];

const insert = (
  root: Tree,
  node: Child,
  parent: Folder | null,
  index: number,
) => {
  const list = parent ? parent.children : root;
  list.splice(Math.max(0, Math.min(index, list.length)), 0, node);
};

/** Takes a node out of the tree; for an unplaced playlist, makes one. */
const detach = (root: Tree, ref: Ref): Child | null => {
  const at = locate(root, ref);
  if (at) return at.list.splice(at.index, 1)[0];
  return ref.kind === 'playlist' ? ref.id : null;
};

/**
 * Moves `drag` next to or into `target`. Returns the new tree, or null when
 * the move is impossible (a folder into itself).
 */
export const move = (
  current: Tree,
  drag: Ref,
  target: Ref,
  position: Position,
  unplaced: string[],
): Tree | null => {
  if (drag.kind === target.kind && drag.id === target.id) return null;
  if (drag.kind === 'folder') {
    const folder = findFolder(current, drag.id);
    if (!folder || contains(folder, target)) return null;
  }
  const root = placeAll(current, unplaced, drag);
  const node = detach(root, drag);
  const to = locate(root, target);
  if (!node || !to) return null;

  const targetNode = to.list[to.index];
  if (isFolder(targetNode)) {
    // Just under an open folder's header is the top of the folder.
    if (
      position === 'into' ||
      (position === 'after' && !targetNode.collapsed)
    ) {
      insert(root, node, targetNode, 0);
      return root;
    }
  }
  insert(root, node, to.parent, to.index + (position === 'after' ? 1 : 0));
  return root;
};

/**
 * Puts a node at the end of a folder, or (folderId null) takes it out of its
 * folders, to the top level just below the folder it was in.
 */
export const moveInto = (
  current: Tree,
  drag: Ref,
  folderId: string | null,
): Tree | null => {
  if (drag.kind === 'folder' && folderId) {
    const folder = findFolder(current, drag.id);
    if (
      !folder ||
      folder.id === folderId ||
      contains(folder, { kind: 'folder', id: folderId })
    )
      return null;
  }
  const root = structuredClone(current);
  const top = root.findIndex(
    (child) => isFolder(child) && contains(child, drag),
  );
  const node = detach(root, drag);
  if (!node) return null;
  const parent = folderId ? findFolder(root, folderId) : null;
  if (folderId && !parent) return null;
  insert(
    root,
    node,
    parent,
    parent ? parent.children.length : top < 0 ? 0 : top + 1,
  );
  return root;
};

/** Adds a folder at the top of `parentId`, or of the whole sidebar. */
export const addFolder = (
  current: Tree,
  folder: Folder,
  parentId: string | null,
  unplaced: string[],
): Tree => {
  if (parentId) {
    const root = structuredClone(current);
    const parent = findFolder(root, parentId);
    if (parent) insert(root, folder, parent, 0);
    return root;
  }
  const root = placeAll(current, unplaced);
  insert(root, folder, null, 0);
  return root;
};

/** Deletes a folder; what it held moves up to where the folder was. */
export const removeFolder = (current: Tree, id: string): Tree => {
  const root = structuredClone(current);
  const at = locate(root, { kind: 'folder', id });
  if (!at) return root;
  const folder = at.list[at.index] as Folder;
  at.list.splice(at.index, 1, ...folder.children);
  return root;
};

export const updateFolder = (
  current: Tree,
  id: string,
  change: Partial<Omit<Folder, 'id' | 'children'>>,
): Tree => {
  const root = structuredClone(current);
  const folder = findFolder(root, id);
  if (folder) Object.assign(folder, change);
  return root;
};
