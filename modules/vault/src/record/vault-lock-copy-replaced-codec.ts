import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// A passkey that held a copy of the lock private key was set up again, and its copy now sits in the
// key store under keyID
export const vaultLockCopyReplacedCodec = defineRecordCodec(
  'vault.lock_copy_replaced',
  z.object({ credentialID: z.string(), keyID: z.string() }),
);
