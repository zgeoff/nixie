import type { LiveDesk, PageNews } from './types.ts';

export function createLiveDesk(): LiveDesk {
  return { expected: new Map(), watches: new Map(), holder: null, isToldWatched: false };
}

// Gives the desktop's input to the page, or to nobody, and tells every open page.
export function writeHolder(live: LiveDesk, connectionID: string | null, atMs: number): void {
  live.holder =
    connectionID === null ? null : { connectionID, lastInputAtMs: atMs, hasInput: true };

  for (const [id, watch] of live.watches) {
    watch.tell(buildControlNews(live, id));
  }
}

export function buildControlNews(live: LiveDesk, connectionID: string): PageNews {
  if (live.holder === null) {
    return { kind: 'control', holder: 'nobody' };
  }

  return {
    kind: 'control',
    holder: live.holder.connectionID === connectionID ? 'here' : 'elsewhere',
  };
}
