# Test harness for Claude

Runs the fork's build as a second YouTube Music instance, beside the real one,
and drives it over the Chrome DevTools Protocol: eval in the page, screenshots,
input, and per-plugin smoke tests. Nothing here ships: electron-builder only
packages `dist/`, `assets/` and a few modules.

```sh
dev/claude/launch.sh --build          # build, start in the background (port 9333)
node dev/claude/cdp.mjs wait          # until loaded; mutes and pauses
node dev/claude/cdp.mjs run dev/claude/fixtures/fake-sidebar.js dev/claude/tests/playlist-folders.js
node dev/claude/tests/playlist-folders-tree.ts   # no app needed
node dev/claude/cdp.mjs shot /tmp/shot.png [x,y,w,h]
dev/claude/stop.sh
```

After a code change: `pnpm build`, then `node dev/claude/cdp.mjs eval 'location.reload()'`
and `wait` (no restart needed for renderer code; restart for backend code).

## Files

- `launch.sh` / `stop.sh`: the instance. Profile in `$PEAR_TEST_DIR`
  (default `/tmp/pear-test`); delete it for a fresh start. Port `$PEAR_CDP_PORT`.
- `cdp.mjs`: `wait`, `eval`, `run` (files), `shot`, `hover`, `click`, `type`, `key`.
  Loads `fixtures/helpers.js` first, every call.
- `fixtures/helpers.js`: `window.pear.*`: `ready`, `silence`, `showSidebar`,
  `publicPlaylists`, `queue` (titles, player state), `sidebar` (playlist rows in
  display order), `row`, `drag` (real DragEvents), `menu` (right-click, pick an
  item), `typeEnter`, `errors`.
- `fixtures/fake-sidebar.js`: the signed-in playlist section, built from public
  playlists (see "Signed out").
- `tests/`: per-plugin checks. A test returns a report of `ok`/`FAIL` lines.
  Add one for each plugin you write.

## Things that cost time to find out

- **Signed out.** The instance has no Google account. Copying the real
  profile's cookies worked once, then the copy came up signed out: Google
  seems to reject a session cookie used from two places. Don't copy it again
  (it could sign out the real app). Public playlists work signed out
  (`/music/get_queue` with a `playlistId`), and `fake-sidebar.js` stands in for
  the user's playlists. Signed out, YouTube also shows a "Sign in" section with
  a button: code looking for the playlist section must check for playlists.
- **Window width.** Below ~1000px YouTube moves the sidebar into a drawer that
  is off-screen and `visibility: hidden`, so nothing in it can take focus.
  `launch.sh` sets 2000×1100; `wait` reports `sidebarVisible`. CDP
  `Emulation.setDeviceMetricsOverride` does not help: it resets when the
  connection closes, and every `cdp.mjs` call is its own connection.
- **Focus.** Closing a CDP connection blurs the page. Focus-then-type across two
  `cdp.mjs` calls fails (a blur commits a rename box first). Do both in one
  `eval` (`pear.typeEnter`).
- **Player.** `app.playerApi` is undefined in this YouTube build: use
  `document.querySelector('#movie_player')`. `getPlayerState()` lags: check
  `video.paused` too. On a page where nothing has played yet, YouTube hides
  the player bar (`ytmusic-player[player-ui-state=INACTIVE]`) and plays with no
  controls until the store gets `SET_PLAYER_UI_STATE: PLAYER_BAR_ONLY`.
- **Queue.** `#queue` `.dispatch()` takes `CLEAR`, `ADD_ITEMS`, `SET_INDEX`,
  `SET_HEADER`, `MOVE_ITEM`, `REMOVE_ITEM`; the redux store is
  `#queue.queue.store.store` (see `src/renderer.ts` for examples).
- **Plugin config echoes.** `setConfig` comes back through `onConfigChange`
  later, possibly after newer changes: don't let the echo overwrite state.
- **Hidden window.** The instance can start with its window unmapped (not in
  `kdotool search`); `shot` then hangs, since nothing paints. Start it a
  second time (`XDG_CONFIG_HOME=/tmp/pear-test ./node_modules/.bin/electron .`):
  that instance hands over and the first one shows its window.
- **DevTools.** An unpackaged build opens DevTools docked, which can shrink
  `innerWidth` to a sliver. Close it from its own target:
  `InspectorFrontendHost.closeWindow()`.
- **Killing.** `pkill -f <pattern>` also matches the shell running it when the
  pattern is in its own command line. Use `stop.sh`.
- **Rebuilding the real app** is `~/bin/pear-rebuild` (needs sudo: the user runs
  it). It swaps `app.asar` into `/opt/YouTube Music` in ~10s; the full RPM only
  when Electron changes.
