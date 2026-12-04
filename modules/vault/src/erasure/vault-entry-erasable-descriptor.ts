import type { ErasableDescriptor } from '@heynixie/log/erasure';
import { vaultEntryErasureKind } from './vault-entry-erasure-kind';

// An entry's forget deletes keys that no record's erasable fields are sealed under: no record kind
// of the vault carries erasable fields yet, so every list is empty. A record of destroyed keys, which
// a lock, an unlock and a removed copy write, ends like a forget does, so it makes a backup due.
export const vaultEntryErasableDescriptor = {
  kind: vaultEntryErasureKind,
  recordKinds: { erasable: [], forgettable: [], unforgettable: [] },
  legacyEnds: [{ kind: 'vault.keys_destroyed' }],
} as const satisfies ErasableDescriptor;
