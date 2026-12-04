import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// Keys that held a secret, or a copy of its key, are gone from the key store. A backup set that
// started before this record may still hold them, so the record makes a backup due and its position
// is the lock's backup state.
export const vaultKeysDestroyedCodec = defineRecordCodec(
  'vault.keys_destroyed',
  z.object({
    entryID: z.string().nullable(),
    cause: z.enum(['lock', 'unlock', 'copy_removed', 'swept']),
  }),
);
