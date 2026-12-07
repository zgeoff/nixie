import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The lock private key was wrapped under a new recovery code, and that copy sits in the key store
// under recoveryKeyID
export const vaultRecoveryCopyReplacedCodec = defineRecordCodec(
  'vault.recovery_copy_replaced',
  z.object({ recoveryKeyID: z.string() }),
);
