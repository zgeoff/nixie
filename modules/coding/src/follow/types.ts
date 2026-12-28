import type { SessionState } from '../types.ts';

// How far nixie has read the service's trail, held in memory. The store holds an earlier place, so a
// start reads the events since that one again, and each of them lands once.
export interface TrailPlace {
  readonly serviceID: string;
  readonly cursor: string;

  // The place in the store. When the store holds another, something else moved it, and that one counts.
  readonly savedCursor: string;
  readonly savedAtMs: number;
}

// How a session is now, as the service said.
export interface LiveState {
  readonly state: SessionState;
  readonly question: string | null;
  readonly lastReply: string | null;
  readonly atMs: number;
}
