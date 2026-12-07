import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// Keys that held a secret, or a copy of its key, are gone from the key store. A backup set that
// started before this record may still hold them, so the record makes a backup due and its position
// is the lock's backup state.
export const vaultKeysDestroyedCodec = defineRecordCodec(
  'vault.keys_destroyed',
  z.object({
    entryID: z.string().nullable(),

    // The last 3 causes are a passkey's lock copy that a second setup replaced, a recovery copy that
    // a new recovery code replaced, and the recovery copy that went with the vault's last lock copy.
    cause: z.enum([
      'lock',
      'unlock',
      'copy_removed',
      'swept',
      'copy_replaced',
      'recovery_replaced',
      'lock_key_removed',
    ]),
  }),
);
