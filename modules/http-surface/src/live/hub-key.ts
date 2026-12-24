import type { WireLiveEvent } from '@heynixie/contract';
import type { FeedEnd, HTTPTransportOptions } from '../types.ts';

// Where the feeds a distribution holds keep the half that only the transport reaches.
export const hubKey: unique symbol = Symbol('nixie.live-hub');

interface LiveSubscription {
  readonly feedID: string;

  // The previews sent since the last take, in order.
  readonly take: () => WireLiveEvent[];

  // Resolves when a preview waits, when the feed ends, or on abort.
  readonly wait: (signal: AbortSignal) => Promise<void>;
  readonly leave: () => void;

  // Ends the feed, and wakes it so it ends now. The first reason stays.
  readonly end: (end: Exclude<FeedEnd, 'stopped'>) => void;

  // Null while the feed goes on.
  readonly readEnd: () => FeedEnd | null;
}

interface ShowRequest {
  readonly feedID: string;
  readonly sessionID: string;

  // Null for a page that shows no thread.
  readonly threadID: string | null;
}

// Where the hub hears of the lock or the end of a session that showed nixie.
export type ShowPorts = Pick<HTTPTransportOptions, 'log' | 'signedIn'>;

export interface LiveHub {
  readonly subscribe: (wantsPreviews: boolean, sessionID: string) => LiveSubscription;

  // Counts the feed as on screen, showing the thread. False when the session has no such feed open.
  readonly show: (request: ShowRequest, ports: ShowPorts) => boolean;

  // Ends every open feed, and each one that opens later.
  readonly stop: () => void;
}
