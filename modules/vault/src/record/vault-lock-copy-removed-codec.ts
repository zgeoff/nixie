import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// A revoked passkey lost its copy of the lock private key
export const vaultLockCopyRemovedCodec = defineRecordCodec(
  'vault.lock_copy_removed',
  z.object({ credentialID: z.string() }),
);
