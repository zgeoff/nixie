import type { ConnectedServer } from '../types.ts';
import type { ListingRetry } from './build-listing-retry.ts';

interface LaterListing {
  readonly server: ConnectedServer;
  readonly atMs: number;
}

export interface Listings {
  readonly due: readonly ConnectedServer[];

  // Those that wait after a failure.
  readonly later: readonly LaterListing[];

  // Those due now included, or null when each server is listed.
  readonly nextAtMs: number | null;
}

// The servers that have no tools yet, each by its own wait. One that never failed is due at once.
export function collectListings(
  servers: readonly ConnectedServer[],
  retries: ReadonlyMap<string, ListingRetry>,
  nowMs: number,
): Listings {
  const unlisted = servers
    .filter((server) => server.tools === null)
    .map((server) => ({ server, atMs: retries.get(server.connectionID)?.retryAtMs ?? nowMs }));

  return {
    due: unlisted.filter((entry) => entry.atMs <= nowMs).map((entry) => entry.server),
    later: unlisted.filter((entry) => entry.atMs > nowMs),
    nextAtMs: unlisted.length === 0 ? null : Math.min(...unlisted.map((entry) => entry.atMs)),
  };
}
