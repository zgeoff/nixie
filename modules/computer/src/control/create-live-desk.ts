import type { LiveDesk, PageNews } from './types.ts';

export function createLiveDesk(): LiveDesk {
  return {
    expected: new Map(),
    watches: new Map(),
    holder: null,
    isToldWatched: false,
    handedBackAtMs: null,
  };
}

// Gives the desktop's input to the page, or to nobody, and tells every open page.
export function writeHolder(live: LiveDesk, connectionID: string | null, atMs: number): void {
  live.holder =
    connectionID === null
      ? null
      : { connectionID, lastInputAtMs: atMs, hasInput: true, closedAtMs: null };

  tellPages(live);
}

// Ends the live view of a page. When it held the desktop, the other pages hear that they can take over.
export function writeClosed(live: LiveDesk, connectionID: string, atMs: number): void {
  live.watches.delete(connectionID);

  if (live.holder?.connectionID === connectionID) {
    live.holder.closedAtMs = atMs;

    tellPages(live);
  }
}

export function buildControlNews(live: LiveDesk, connectionID: string): PageNews {
  if (live.holder === null || live.holder.closedAtMs !== null) {
    return { kind: 'control', holder: 'nobody' };
  }

  return {
    kind: 'control',
    holder: live.holder.connectionID === connectionID ? 'here' : 'elsewhere',
  };
}

function tellPages(live: LiveDesk): void {
  for (const [id, watch] of live.watches) {
    watch.tell(buildControlNews(live, id));
  }
}
