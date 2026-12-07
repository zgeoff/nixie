import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The user turned do not disturb on or off. It sits on no thread, because it belongs to no call.
export const callDoNotDisturbSetCodec = defineRecordCodec(
  'call.do_not_disturb_set',
  z.object({ on: z.boolean() }),
);
