// Smoke test for src/plugins/window-controls.
//   node dev/claude/cdp.mjs run dev/claude/tests/window-controls.js
// Returns a report: each check, ok or FAIL. Maximizes the window and restores
// it; doesn't press close (that would end the instance).
(async () => {
  const report = [];
  const check = (name, ok, detail = '') =>
    report.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
  const rect = (el) => el.getBoundingClientRect();

  const controls = document.querySelector('#pear-window-controls');
  check('controls present', !!controls);
  if (!controls) return report.join('\n');

  const nav = document.querySelector('ytmusic-nav-bar');
  const right = nav.querySelector('.right-content');
  check('last in the right-hand group', right.lastElementChild === controls);
  check(
    'flush with the bar right edge',
    Math.abs(rect(controls).right - rect(nav).right) < 1,
    `${rect(controls).right} vs ${rect(nav).right}`,
  );
  check(
    'full bar height',
    rect(controls).top <= rect(nav).top && rect(controls).bottom >= rect(nav).bottom,
    `${rect(controls).top}-${rect(controls).bottom} in ${rect(nav).top}-${rect(nav).bottom}`,
  );
  const others = [...right.children].filter(
    (e) => e !== controls && rect(e).width > 0,
  );
  check(
    'no overlap with YouTube buttons',
    others.every((e) => rect(e).right <= rect(controls).left),
  );
  check(
    'buttons opt out of window drag',
    getComputedStyle(controls).webkitAppRegion === 'no-drag',
  );

  const close = controls.querySelector('.pear-window-controls-close');
  const { x, y } = rect(close);
  check(
    'close takes clicks',
    document.elementFromPoint(x + 20, y + rect(close).height / 2)?.closest('button') === close,
  );

  const maximize = controls.querySelector('.pear-window-controls-maximize');
  const waitFor = async (want) => {
    for (let i = 0; i < 30 && controls.hasAttribute('maximized') !== want; i++) {
      await pear.sleep(100);
    }
    return controls.hasAttribute('maximized') === want;
  };
  const was = controls.hasAttribute('maximized');
  maximize.click();
  check('maximize toggles', await waitFor(!was), maximize.title);
  maximize.click();
  check('and back', await waitFor(was), maximize.title);

  check('no page errors', pear.errors().length === 0, pear.errors().join('; '));
  return report.join('\n');
})();
