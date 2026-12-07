import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// A passkey got its first copy of the lock private key, which the key store holds under keyID
export const vaultLockCopyAddedCodec = defineRecordCodec(
  'vault.lock_copy_added',
  z.object({ credentialID: z.string(), keyID: z.string() }),
);
