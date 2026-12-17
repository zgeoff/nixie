import { describeError } from '../../act/describe-error.ts';
import type { Store } from '../../core-tier/types.ts';

// Scrubs the store, and returns why it could not, as when a reader still holds the log, so the
// caller can go on and scrub again later.
export async function runScrub(store: Store): Promise<string | null> {
  try {
    await store.scrub();

    return null;
  } catch (error) {
    return describeError(error);
  }
}
