import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const vaultGroupRemovedCodec = defineRecordCodec(
  'vault.group_removed',
  z.object({ groupID: z.string() }),
);
