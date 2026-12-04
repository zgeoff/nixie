import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const vaultGroupChangedCodec = defineRecordCodec(
  'vault.group_changed',
  z.object({ entryID: z.string(), groupID: z.string(), version: z.int() }),
);
