#!/usr/bin/env node
// Drives the instance started by launch.sh over the Chrome DevTools Protocol.
//
//   node dev/claude/cdp.mjs wait                 until the page and sidebar are up
//   node dev/claude/cdp.mjs eval '<js>'          print the (awaited) result
//   node dev/claude/cdp.mjs run file.js [more]   eval files in order, print the last
//   node dev/claude/cdp.mjs shot out.png [x,y,w,h]   screenshot, optionally a clip
//   node dev/claude/cdp.mjs hover x,y out.png [clip]  move the mouse, then shoot
//   node dev/claude/cdp.mjs click x,y [right]
//   node dev/claude/cdp.mjs type 'text'          into the focused element
//   node dev/claude/cdp.mjs key Enter|Escape|F2|Tab|ArrowDown|ArrowUp
//
// Every call loads fixtures/helpers.js first (window.pear.*). Each call is its
// own CDP connection, and closing one blurs the page: anything that needs
// focus to last (focus an input, then type) belongs inside a single eval.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const port = process.env.PEAR_CDP_PORT ?? 9333;
const [cmd, ...args] = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const page = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const target = targets.find(
        (t) => t.type === 'page' && t.url.includes('music.youtube.com'),
      );
      if (target) return target;
    } catch {
      // Not listening yet.
    }
    await sleep(500);
  }
  throw new Error(`no YouTube Music page on port ${port}: run launch.sh`);
};

const ws = new WebSocket((await page()).webSocketDebuggerUrl);
let lastId = 0;
const pending = new Map();
ws.onmessage = (message) => {
  const data = JSON.parse(message.data);
  pending.get(data.id)?.(data);
  pending.delete(data.id);
};
await new Promise((resolve) => (ws.onopen = resolve));
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++lastId;
    pending.set(id, (data) =>
      data.error ? reject(new Error(data.error.message)) : resolve(data.result),
    );
    ws.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const details = result.exceptionDetails;
    throw new Error(details.exception?.description ?? details.text);
  }
  return result.result.value;
};
const print = (value) =>
  console.log(
    typeof value === 'string' ? value : JSON.stringify(value, null, 1),
  );
const point = (text) => text.split(',').map(Number);
const shoot = async (file, clip) => {
  const params = { format: 'png' };
  if (clip) {
    const [x, y, width, height] = point(clip);
    params.clip = { x, y, width, height, scale: 1 };
  }
  const { data } = await send('Page.captureScreenshot', params);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log('saved', file);
};
const keys = {
  Enter: 13,
  Escape: 27,
  Tab: 9,
  F2: 113,
  ArrowUp: 38,
  ArrowDown: 40,
};

// Right after launch the page exists before it can run scripts: retry.
const helpers = readFileSync(join(here, 'fixtures/helpers.js'), 'utf8');
for (let tries = 0; ; tries++) {
  try {
    await evaluate(helpers);
    break;
  } catch (error) {
    if (tries >= 40) throw error;
    await sleep(500);
  }
}

switch (cmd) {
  case 'wait':
    print(await evaluate('pear.ready()'));
    break;
  case 'eval':
    print(await evaluate(args[0]));
    break;
  case 'run': {
    let value;
    for (const file of args) value = await evaluate(readFileSync(file, 'utf8'));
    print(value);
    break;
  }
  case 'shot':
    await shoot(args[0], args[1]);
    break;
  case 'hover': {
    const [x, y] = point(args[0]);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await sleep(300);
    await shoot(args[1], args[2]);
    break;
  }
  case 'click': {
    const [x, y] = point(args[0]);
    const button = args[1] === 'right' ? 'right' : 'left';
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button,
        clickCount: 1,
      });
    }
    break;
  }
  case 'type':
    await send('Input.insertText', { text: args[0] });
    break;
  case 'key':
    for (const type of ['rawKeyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', {
        type,
        key: args[0],
        code: args[0],
        windowsVirtualKeyCode: keys[args[0]],
      });
    }
    break;
  default:
    console.error(readFileSync(fileURLToPath(import.meta.url), 'utf8')
      .split('\n').slice(1, 15).join('\n'));
    process.exitCode = 2;
}
ws.close();
