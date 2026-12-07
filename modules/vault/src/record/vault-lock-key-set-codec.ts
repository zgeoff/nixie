import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The vault got a lock key pair: its public key as base64url, and the key store ID of the lock
// private key wrapped under the recovery code. The record holds no part of the private key.
export const vaultLockKeySetCodec = defineRecordCodec(
  'vault.lock_key_set',
  z.object({ publicKey: z.string(), recoveryKeyID: z.string() }),
);
