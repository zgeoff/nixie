import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { callEndedBys } from './call-ended-by';

// `minutes` counts the minutes the call was open, each started minute as one. `wake` says whether
// the end wakes its thread: the thread that rang a call woke once already when the call was
// answered, so that end wakes nothing. An end written before the field existed wakes its thread.
export const callEndedCodec = defineRecordCodec(
  'call.ended',
  z.object({
    callID: z.string(),
    endedBy: z.enum(callEndedBys),
    minutes: z.int().nonnegative(),
    wake: z.boolean().default(true),
  }),
);
