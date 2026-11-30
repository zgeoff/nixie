import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const sandboxSleptCodec = defineRecordCodec(
  'sandbox.slept',
  z.object({ sandboxID: z.string() }),
);
