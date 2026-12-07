// Unit check of the folder tree operations (no app needed):
//   node dev/claude/tests/playlist-folders-tree.ts
import assert from 'node:assert/strict';

import {
  addFolder,
  move,
  moveInto,
  removeFolder,
  type Tree,
} from '../../../src/plugins/playlist-folders/tree.ts';

const bg = { id: 'bg', name: 'Background', collapsed: true, children: ['a', 'b'] };
const tree: Tree = [bg];
// The sidebar shows unplaced playlists first, then the tree.
const unplaced = ['LM', 'Alex', 'Top', 'Shower', 'SE'];
const folder = { kind: 'folder', id: 'bg' } as const;
const playlist = (id: string) => ({ kind: 'playlist', id }) as const;
// Folders as "[name: children]", to compare at a glance.
const show = (t: Tree | null) =>
  t?.map((c) => (typeof c === 'string' ? c : `[${c.name}: ${c.children.join(',')}]`));

const cases: [string, Tree | null, unknown][] = [
  [
    'folder before an unplaced playlist places them all',
    move(tree, folder, playlist('Alex'), 'before', unplaced),
    ['LM', '[Background: a,b]', 'Alex', 'Top', 'Shower', 'SE'],
  ],
  [
    'folder after a playlist',
    move(tree, folder, playlist('Shower'), 'after', unplaced),
    ['LM', 'Alex', 'Top', 'Shower', '[Background: a,b]', 'SE'],
  ],
  [
    'after a collapsed folder is below it, not inside',
    move(['Alex', bg], playlist('Alex'), folder, 'after', []),
    ['[Background: a,b]', 'Alex'],
  ],
  [
    'after an open folder is its top',
    move(['Alex', { ...bg, collapsed: false }], playlist('Alex'), folder, 'after', []),
    ['[Background: Alex,a,b]'],
  ],
  [
    'into a folder goes first',
    move(['Shower', bg], playlist('Shower'), folder, 'into', []),
    ['[Background: Shower,a,b]'],
  ],
  [
    'out of a folder lands just below it',
    moveInto(['x', bg, 'y'], playlist('a'), null),
    ['x', '[Background: b]', 'a', 'y'],
  ],
  [
    'move to folder appends',
    moveInto(['Alex', bg], playlist('Alex'), 'bg'),
    ['[Background: a,b,Alex]'],
  ],
  [
    'a new top-level folder goes above everything',
    addFolder(tree, { id: 'n', name: 'New', collapsed: false, children: [] }, null, unplaced),
    ['[New: ]', 'LM', 'Alex', 'Top', 'Shower', 'SE', '[Background: a,b]'],
  ],
  [
    'deleting a folder keeps its playlists in place',
    removeFolder(['x', bg, 'y'], 'bg'),
    ['x', 'a', 'b', 'y'],
  ],
  ['a folder cannot go inside itself', move(tree, folder, playlist('a'), 'before', []), undefined],
];

for (const [name, actual, expected] of cases) {
  assert.deepEqual(show(actual), expected, name);
  console.log(`ok  ${name}`);
}
