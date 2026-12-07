#!/usr/bin/env bash
# Runs the fork's current build as a second, separate YouTube Music instance
# that Claude can drive over the Chrome DevTools Protocol (see cdp.mjs).
#
#   dev/claude/launch.sh [--build]    run in the background; stop with stop.sh
#
# The profile lives in $PEAR_TEST_DIR (default /tmp/pear-test), so it runs
# beside the real app without touching it. It is signed out: don't copy the
# real profile's cookies in (Google rejected a copied session after a day).
# Use public playlists and the fixtures instead.
set -euo pipefail

REPO=$(cd "$(dirname "$0")/../.." && pwd)
DIR=${PEAR_TEST_DIR:-/tmp/pear-test}
PORT=${PEAR_CDP_PORT:-9333}
export PATH="$HOME/.local/share/pear-build/bin:$PATH"

cd "$REPO"
[[ ${1:-} == --build ]] && pnpm build >/dev/null

profile="$DIR/YouTube Music"
mkdir -p "$profile"
# Wide enough that YouTube shows the sidebar (below ~1000px it hides it in a
# drawer, where nothing can take focus). No resume: start silent.
node -e '
  const fs = require("fs");
  const file = process.argv[1];
  const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
  config["window-size"] = { width: 2000, height: 1100 };
  config["window-maximized"] = false;
  config.url = "https://music.youtube.com/";
  config.options = { ...config.options, resumeOnStart: false };
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
' "$profile/config.json"

XDG_CONFIG_HOME="$DIR" nohup ./node_modules/.bin/electron . \
  --remote-debugging-port="$PORT" >"$DIR/electron.log" 2>&1 &
echo "Started (pid $!, log $DIR/electron.log). Next: node dev/claude/cdp.mjs wait"
