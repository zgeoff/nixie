import type { ConnectedServer } from '../types.ts';
import type { ListingRetry } from './build-listing-retry.ts';
import { isSignInNeeded } from './is-sign-in-needed.ts';

// How the listings of one server went. A server that is not in the map was not asked since nixie started,
// or since it last changed.
export interface ServerTimes {
  // When a listing last worked, or null when none did.
  readonly listedAtMs: number | null;

  // Set while the latest listing failed.
  readonly retry: ListingRetry | null;
}

interface LaterListing {
  readonly server: ConnectedServer;
  readonly atMs: number;
}

export interface Listings {
  readonly due: readonly ConnectedServer[];

  // Each server that failed, whose next try is still to come.
  readonly later: readonly LaterListing[];

  // When the next round has something to do by the clock alone, or null for never.
  readonly nextAtMs: number | null;
}

// Which servers to ask now, and when to ask each that failed again. A round begins when some work starts
// or a try is due, so a server whose listing is no longer fresh is due in each.
export function collectListings(
  servers: readonly ConnectedServer[],
  times: ReadonlyMap<string, ServerTimes>,
  nowMs: number,
): Listings {
  const asked = servers
    .filter((server) => !isSignInNeeded(server))
    .map((server) => ({ server, next: pickNextListing(times.get(server.id), nowMs) }));

  const wakes = asked.flatMap((entry) => (entry.next.isTimed ? [entry.next.atMs] : []));

  return {
    due: asked.filter((entry) => entry.next.atMs <= nowMs).map((entry) => entry.server),
    later: asked
      .filter((entry) => entry.next.atMs > nowMs && entry.next.isTimed)
      .map((entry) => ({ server: entry.server, atMs: entry.next.atMs })),
    nextAtMs: wakes.length === 0 ? null : Math.min(...wakes),
  };
}

// The start of any work asks for a listing, which one this fresh still answers.
const FRESH_MS = 60_000;

// atMs is when a round may ask again, and isTimed whether the clock alone starts one for it.
function pickNextListing(
  times: ServerTimes | undefined,
  nowMs: number,
): { atMs: number; isTimed: boolean } {
  if (times === undefined) {
    return { atMs: nowMs, isTimed: true };
  }

  return times.retry === null
    ? { atMs: (times.listedAtMs ?? nowMs) + FRESH_MS, isTimed: false }
    : { atMs: times.retry.retryAtMs, isTimed: true };
}
