import type { Store } from '@heynixie/core';
import { notebook } from '@heynixie/notebook';

// The notes that every caller of an assistant shares, the owner and each narrower caller alike.
// It exports the operations that only read, so a distribution can grant them to a caller such as
// a phone call without naming them. It is a plain record, so a distribution plans it as a bundle.
export function knowledge(store: Store) {
  return {
    features: [notebook(store.space('notes'))],
    exports: { reads: ['notebook.search'] },
  } as const;
}
