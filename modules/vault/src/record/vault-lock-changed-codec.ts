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

    // the key store ID of the entry key sealed to the lock public key; absent for an unlock, and for
    // a lock whose secret key is wrapped for each of the entry's own passkeys
    entryKeyID: z.string().exactOptional(),
  }),
);
