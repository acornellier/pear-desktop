import type { QueueItem } from '@/types/datahost-get-state';
import type { MusicPlayer } from '@/types/music-player';
import type { MusicPlayerAppElement } from '@/types/music-player-app-element';
import type { QueueElement } from '@/types/queue';

/*
 * Plays several playlists as one: every track goes into the queue, which
 * YouTube then plays like any other.
 */

type QueueResponse = { queueDatas?: { content?: QueueItem }[] };

const videoOf = (item: QueueItem) =>
  item.playlistPanelVideoRenderer ??
  item.playlistPanelVideoWrapperRenderer?.primaryRenderer
    .playlistPanelVideoRenderer;

const shuffled = <T>(list: T[]) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const fetchTracks = async (app: MusicPlayerAppElement, browseId: string) => {
  const result = await app.networkManager.fetch<
    QueueResponse,
    { playlistId: string }
  >('/music/get_queue', { playlistId: browseId.replace(/^VL/, '') });
  return (result.queueDatas ?? [])
    .map((data) => data.content)
    .filter((item): item is QueueItem => !!item);
};

/**
 * Replaces the queue with the tracks of `playlists` (browse ids), in order or
 * shuffled, and starts the first. Returns the number of tracks queued.
 */
export const playPlaylists = async (
  playlists: string[],
  { shuffle, title }: { shuffle: boolean; title: string },
) => {
  const app = document.querySelector<MusicPlayerAppElement>('ytmusic-app');
  const queue = document.querySelector<QueueElement>('#queue');
  if (!app || !queue) return 0;

  // In parallel: a folder can hold many playlists. One that fails (deleted,
  // say) is left out rather than stopping the rest.
  const results = await Promise.allSettled(
    playlists.map((id) => fetchTracks(app, id)),
  );
  const seen = new Set<string>();
  const tracks = results
    .flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    .filter((item) => {
      const id = videoOf(item)?.videoId;
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  if (!tracks.length) return 0;
  const items = shuffle ? shuffled(tracks) : tracks;

  const store = queue.queue.store.store;
  queue.dispatch({ type: 'CLEAR' });
  queue.dispatch({
    type: 'ADD_ITEMS',
    payload: {
      nextQueueItemId: store.getState().queue.nextQueueItemId,
      index: 0,
      items,
      shuffleEnabled: false,
      shouldAssignIds: true,
    },
  });
  queue.dispatch({
    type: 'SET_HEADER',
    payload: {
      title: { runs: [{ text: title }] },
      subtitle: { runs: [{ text: '' }] },
      buttons: [],
    },
  });
  queue.dispatch({ type: 'SET_INDEX', payload: 0 });
  // Nothing played since the page loaded: YouTube still hides its player bar.
  if (
    document
      .querySelector('ytmusic-player')
      ?.getAttribute('player-ui-state') === 'INACTIVE'
  ) {
    store.dispatch({ type: 'SET_PLAYER_UI_STATE', payload: 'PLAYER_BAR_ONLY' });
  }

  // Selecting a track loads it, but doesn't always start it.
  const first = videoOf(items[0])?.videoId;
  const player = document.querySelector<HTMLElement & MusicPlayer>(
    '#movie_player',
  );
  if (!player) return items.length;
  let nudged = -Infinity;
  for (let tries = 0; tries < 25; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const state = player.getPlayerState();
    const video = document.querySelector('video');
    if (state === 1 || (video && !video.paused)) break;
    // -1 unstarted, 2 paused, 5 cued: loaded but waiting.
    const waiting = state === -1 || state === 2 || state === 5;
    if (
      waiting &&
      player.getVideoData()?.video_id === first &&
      tries - nudged >= 5
    ) {
      player.playVideo();
      nudged = tries;
    }
  }
  return items.length;
};
