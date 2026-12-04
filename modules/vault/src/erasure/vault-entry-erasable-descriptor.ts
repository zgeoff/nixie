import type { ErasableDescriptor } from '@heynixie/log/erasure';
import { vaultEntryErasureKind } from './vault-entry-erasure-kind';

// An entry's forget deletes keys that no record's erasable fields are sealed under: no record kind
// of the vault carries erasable fields yet, so every list is empty.
export const vaultEntryErasableDescriptor = {
  kind: vaultEntryErasureKind,
  recordKinds: { erasable: [], forgettable: [], unforgettable: [] },
  legacyEnds: [],
} as const satisfies ErasableDescriptor;
