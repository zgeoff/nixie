import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const vaultSecretChangedCodec = defineRecordCodec(
  'vault.secret_changed',
  z.object({ entryID: z.string(), secretKeyID: z.string(), version: z.int() }),
);
