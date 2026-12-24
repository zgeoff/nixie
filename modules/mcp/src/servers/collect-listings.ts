import type { ConnectedServer } from '../types.ts';
import type { ListingRetry } from './build-listing-retry.ts';

export interface Listings {
  // To list now.
  readonly due: readonly ConnectedServer[];

  // The earliest time that a server is due, those due now included, or null when each is listed.
  readonly nextAtMs: number | null;

  // Why the last listing of each server that waits failed.
  readonly failures: readonly unknown[];
}

// The servers that have no tools yet, each by its own wait. One that never failed is due at once.
export function collectListings(
  servers: readonly ConnectedServer[],
  retries: ReadonlyMap<string, ListingRetry>,
  nowMs: number,
): Listings {
  const unlisted = servers
    .filter((server) => server.tools === null)
    .map((server) => ({ server, retry: retries.get(server.connectionID) }));

  const dueTimes = unlisted.map((entry) => entry.retry?.retryAtMs ?? nowMs);

  return {
    due: unlisted
      .filter((entry) => entry.retry === undefined || entry.retry.retryAtMs <= nowMs)
      .map((entry) => entry.server),
    nextAtMs: dueTimes.length === 0 ? null : Math.min(...dueTimes),
    failures: unlisted.flatMap((entry) => (entry.retry === undefined ? [] : [entry.retry.error])),
  };
}
