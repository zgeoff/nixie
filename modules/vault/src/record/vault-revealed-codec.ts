import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const vaultRevealedCodec = defineRecordCodec(
  'vault.revealed',
  z.object({ entryID: z.string(), deviceID: z.string() }),
);
