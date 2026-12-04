import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// An entry's lock turned on or off. Its secret now sits under a new key, which the entry names.
export const vaultLockChangedCodec = defineRecordCodec(
  'vault.lock_changed',
  z.object({
    entryID: z.string(),
    isLocked: z.boolean(),
    secretKeyID: z.string(),
    version: z.int(),
  }),
);
