import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// Timings and flags only, never audio or text.
export const callTurnTimedCodec = defineRecordCodec(
  'call.turn_timed',
  z.object({
    callID: z.string(),
    handOffID: z.string(),

    // from the answer's send to its first spoken words, or null when the speech layer spoke none
    firstAudioMs: z.number().nonnegative().nullable(),

    // from the hand-off to the answer's send
    handOffWaitMs: z.number().nonnegative(),
    cutOffByLayer: z.boolean(),
    interruptedByYou: z.boolean(),
  }),
);
