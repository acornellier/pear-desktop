// Signed out, YouTube shows no playlists in the sidebar. This builds the
// signed-in playlist section from public playlists, so sidebar plugins
// (playlist-folders) have real rows to work on: real ytmusic-guide-entry-renderer
// elements, rendered by YouTube from guideEntryRenderer data.
// The first row is pinned (like Liked Music). Run on Home, after `wait`.
(async () => {
  await pear.showSidebar();
  document.querySelector('.pear-fake-sidebar')?.remove();
  const ids = pear.publicPlaylists().slice(0, 6);
  const names = ['Liked Music', 'Alex', 'Your Top Songs 2021', 'Shower', 'Road Trip', 'Episodes for Later'];
  const section = document.createElement('ytmusic-guide-section-renderer');
  section.className = 'style-scope ytmusic-guide-renderer pear-fake-sidebar';
  document.querySelector('ytmusic-guide-renderer #sections').append(section);
  section.data = {
    items: ids.map((id, i) => ({
      guideEntryRenderer: {
        navigationEndpoint: { browseEndpoint: { browseId: `VL${id}` } },
        formattedTitle: { runs: [{ text: names[i] ?? id }] },
        formattedSubtitle: { runs: [{ text: 'Test playlist' }] },
        ...(i === 0 && {
          subtitleBadges: [
            { musicInlineBadgeRenderer: { icon: { iconType: 'KEEP' } } },
          ],
        }),
      },
    })),
  };
  await pear.sleep(500);
  // Stands in for the "New playlist" button, which plugins look for.
  section
    .querySelector('#buttons')
    .append(document.createElement('yt-button-renderer'));
  await pear.sleep(1500);
  return pear.sidebar();
})();
