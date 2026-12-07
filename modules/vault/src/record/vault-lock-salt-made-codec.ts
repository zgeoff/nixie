import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The vault got its salt, the PRF input of every lock copy: 32 random bytes as base64url. The vault
// makes it once.
export const vaultLockSaltMadeCodec = defineRecordCodec(
  'vault.lock_salt_made',
  z.object({ salt: z.string() }),
);
