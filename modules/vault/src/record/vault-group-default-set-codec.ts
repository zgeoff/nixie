import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const vaultGroupDefaultSetCodec = defineRecordCodec(
  'vault.group_default_set',
  z.object({ groupID: z.string() }),
);
