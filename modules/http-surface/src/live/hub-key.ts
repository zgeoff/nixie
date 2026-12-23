import type { WireLiveEvent } from '@heynixie/contract';

// Where the feeds a distribution holds keep the half that only the transport reaches.
export const hubKey: unique symbol = Symbol('nixie.live-hub');

// Why a feed ends: its session did, or nixie stops.
export type FeedEnd = 'signed-out' | 'stopped';

export interface FeedOwner {
  readonly sessionID: string;

  // Kept only while the feed is open, so its session can be checked again.
  readonly token: string;
}

interface LiveSubscription {
  readonly feedID: string;

  // The previews sent since the last take, in order.
  readonly take: () => WireLiveEvent[];

  // Resolves when a preview waits, when the feed ends, or on abort.
  readonly wait: (signal: AbortSignal) => Promise<void>;
  readonly leave: () => void;

  // Null while the feed goes on.
  readonly readEnd: () => FeedEnd | null;
}

interface ShowRequest {
  readonly feedID: string;
  readonly sessionID: string;

  // Null for a page that shows no thread.
  readonly threadID: string | null;
}

export interface LiveHub {
  readonly subscribe: (wantsPreviews: boolean, owner: FeedOwner) => LiveSubscription;

  // Counts the feed as on screen, showing the thread. False when the session has no such feed open.
  readonly show: (request: ShowRequest) => boolean;

  // The owners of the open feeds, one per session, so each can be checked again.
  readonly collectOwners: () => readonly FeedOwner[];

  // Ends every open feed of the session, and wakes it so it ends now.
  readonly endSession: (sessionID: string) => void;

  // Ends every open feed, and each one that opens later.
  readonly stop: () => void;
}
