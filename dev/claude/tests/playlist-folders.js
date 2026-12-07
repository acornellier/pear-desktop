// Smoke test for src/plugins/playlist-folders, on the fake sidebar.
//   node dev/claude/cdp.mjs run dev/claude/fixtures/fake-sidebar.js dev/claude/tests/playlist-folders.js
// Returns a report: each check, ok or FAIL, and the sidebar as it ends up.
// Starts by deleting every folder, so it can run again.
(async () => {
  const report = [];
  const check = (name, ok, detail = '') =>
    report.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
  const folders = () =>
    [...document.querySelectorAll('[pf-folder]')].map(
      (r) => r.querySelector('.title')?.textContent,
    );

  for (const name of folders()) pear.menu(name, 'Delete folder');
  await pear.sleep(200);
  check('clean start', folders().length === 0, folders().join(', '));

  // New folder: the button opens a rename box, Enter commits.
  document.querySelector('.pf-new-folder').click();
  const focused = document.activeElement?.classList.contains('pf-rename');
  check('new folder focuses rename', focused);
  if (focused) pear.typeEnter('Mix');
  await pear.sleep(300);
  check('folder named', folders().includes('Mix'), folders().join(', '));

  // Drag playlists in, and one above the folder.
  pear.drag('Shower', 'Mix', 0.5);
  pear.drag('Road Trip', 'Mix', 0.5);
  pear.drag('Alex', 'Mix', 0.1);
  const lines = pear.sidebar().split('\n');
  const at = (text) => lines.findIndex((l) => l.trim() === text);
  check('drag into folder', lines.includes('  Road Trip') && lines.includes('  Shower'));
  check('manual order: Alex above Mix', at('Alex') >= 0 && at('Alex') < at('[F] Mix'));

  // Collapse hides the children; a folder click must not navigate.
  const url = location.href;
  pear.row('Mix').querySelector('tp-yt-paper-item').click();
  await pear.sleep(200);
  check('collapse hides children', pear.sidebar().includes('Shower (hidden)'));
  check('folder click stays on page', location.href === url);
  pear.row('Mix').querySelector('tp-yt-paper-item').click();

  // Cycles are refused.
  pear.menu('Mix', 'New folder inside');
  await pear.sleep(200);
  if (document.activeElement?.classList.contains('pf-rename')) pear.typeEnter('Inner');
  await pear.sleep(200);
  pear.drag('Mix', 'Inner', 0.5);
  check('no folder inside itself', pear.sidebar().includes('[F] Mix'));
  pear.menu('Inner', 'Delete folder');

  // Play the folder: its tracks replace the queue and start playing.
  document.querySelector('video').muted = true;
  pear.row('Mix').querySelector('.pf-play').click();
  let q;
  for (let i = 0; i < 30; i++) {
    await pear.sleep(250);
    q = pear.queue();
    if (!document.querySelector('video').paused) break;
  }
  check('play folder fills queue', q.length > 20, `${q.length} tracks`);
  const video = document.querySelector('video');
  check('play folder starts', !video.paused, `state ${q.state}, ${q.playing}`);
  check(
    'player bar shown',
    document.querySelector('ytmusic-player')?.getAttribute('player-ui-state') !== 'INACTIVE',
  );
  pear.silence();

  check('no page errors', pear.errors().length === 0, pear.errors().join('; '));
  return `${report.join('\n')}\n\n${pear.sidebar()}`;
})();
