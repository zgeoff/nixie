import type { ExpectedWatch, LiveDesk, PageNews } from './types.ts';

export function createLiveDesk(): LiveDesk {
  return {
    expected: new Map(),
    opening: new Set(),
    watches: new Map(),
    pendingConnection: null,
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
  live.opening.delete(connectionID);
  live.watches.delete(connectionID);

  if (live.holder?.connectionID === connectionID) {
    live.holder.closedAtMs = atMs;

    tellPages(live);
  }
}

// How long a page has to open its connection.
const EXPECTED_FOR_MS = 60_000;

export function isExpectedStill(expected: ExpectedWatch, nowMs: number): boolean {
  return expected.atMs + EXPECTED_FOR_MS >= nowMs;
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
