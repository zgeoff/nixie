import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const vaultOriginAddedCodec = defineRecordCodec(
  'vault.origin_added',
  z.object({ entryID: z.string(), origin: z.string(), version: z.int() }),
);
