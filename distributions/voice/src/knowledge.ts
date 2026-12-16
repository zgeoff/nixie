import type { Store } from '@heynixie/core';
import { notebook } from '@heynixie/notebook';
import { bundle } from '@heynixie/runtime';

// The notebook every caller shares: the owner and each phone call reach the same notes. It
// exports nothing, because no other part of this assistant builds on it.
export function knowledge(store: Store) {
  return bundle({ features: [notebook(store.space('notes'))] });
}
