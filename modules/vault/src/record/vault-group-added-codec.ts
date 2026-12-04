import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const vaultGroupAddedCodec = defineRecordCodec(
  'vault.group_added',
  z.object({ groupID: z.string(), shortID: z.string(), name: z.string() }),
);
