import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const vaultEntryReadyCodec = defineRecordCodec(
  'vault.entry_ready',
  z.object({ entryID: z.string() }),
);
