import type { Store } from '../../core-tier/types.ts';

// Why a scrub could not run, as when a reader still holds the log.
export interface BlockedScrub {
  readonly error: unknown;
}

// Scrubs the store, or returns what blocked it, so the caller can go on and scrub again later.
export async function runScrub(store: Store): Promise<BlockedScrub | null> {
  try {
    await store.scrub();

    return null;
  } catch (error) {
    return { error };
  }
}
