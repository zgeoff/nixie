import type { Store } from '@heynixie/core';
import { notebook } from '@heynixie/notebook';

// The notes that every caller of an assistant shares, the owner and each narrower caller alike.
// It is a plain bundle record, so a distribution plans it without this package naming the runtime.
export function knowledge(store: Store) {
  return { features: [notebook(store.space('notes'))], exports: {} } as const;
}
