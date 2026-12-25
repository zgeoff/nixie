import type { ConnectedServer } from '../types.ts';
import type { ListingRetry } from './build-listing-retry.ts';
import { isSignInNeeded } from './is-sign-in-needed.ts';
import { pickAsksAgain } from './pick-asks-again.ts';

// When nixie last heard a server's tools, and how it failed since. A server that is not in the map
// was not asked since nixie started, or since it last changed.
export interface ServerTimes {
  readonly listedAtMs: number | null;
  readonly retry: ListingRetry | null;
}

interface LaterListing {
  readonly server: ConnectedServer;
  readonly atMs: number;
}

export interface Listings {
  readonly due: readonly ConnectedServer[];
  readonly later: readonly LaterListing[];

  // When the next round has something to do by the clock alone, or null for no server that nixie can
  // ask.
  readonly nextAtMs: number | null;
}

// Which servers to ask now, and when to ask each other. A round begins when some work starts or a time
// comes, so a server whose listing is no longer fresh is due in each.
export function collectListings(
  servers: readonly ConnectedServer[],
  times: ReadonlyMap<string, ServerTimes>,
  nowMs: number,
): Listings {
  const asked = servers
    .filter((server) => !isSignInNeeded(server))
    .map((server) => {
      const known = times.get(server.id) ?? { listedAtMs: null, retry: null };
      const next = pickTimes(known, nowMs);
      const notBeforeMs = pickAsksAgain(server, nowMs) ?? 0;

      return {
        server,
        dueAtMs: Math.max(next.dueAtMs, notBeforeMs),
        wakeAtMs: Math.max(next.wakeAtMs, notBeforeMs),
      };
    });

  return {
    due: asked.filter((entry) => entry.dueAtMs <= nowMs).map((entry) => entry.server),
    later: asked
      .filter((entry) => entry.dueAtMs > nowMs)
      .map((entry) => ({ server: entry.server, atMs: entry.wakeAtMs })),
    nextAtMs: asked.length === 0 ? null : Math.min(...asked.map((entry) => entry.wakeAtMs)),
  };
}

// The start of any work asks for a listing, which one this fresh still answers.
const FRESH_MS = 60_000;
const EVERY_MS = 60 * 60_000;

// dueAtMs is when a round may ask again, and wakeAtMs when the clock starts one for it.
function pickTimes(times: ServerTimes, nowMs: number): { dueAtMs: number; wakeAtMs: number } {
  if (times.retry !== null) {
    return { dueAtMs: times.retry.retryAtMs, wakeAtMs: times.retry.retryAtMs };
  }

  if (times.listedAtMs === null) {
    return { dueAtMs: nowMs, wakeAtMs: nowMs };
  }

  return { dueAtMs: times.listedAtMs + FRESH_MS, wakeAtMs: times.listedAtMs + EVERY_MS };
}
