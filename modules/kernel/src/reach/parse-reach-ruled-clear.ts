import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import { STORED_CREDITS } from '../act/stored-credits.ts';
import { REACH_RULED } from './constants.ts';

const ruledClear = z.object({
  work: z.string(),
  ruling: z.enum(['allow', 'ask', 'deny']),
  place: z.string(),

  // The items that decided the ruling, left out when none did.
  credits: STORED_CREDITS.optional(),
});

// The one reader of the clear fields of a ruling on a place that background work names. Nothing reads
// its sealed words back.
export function parseReachRuledClear(clear: unknown): z.output<typeof ruledClear> {
  return parseStored(REACH_RULED, ruledClear, clear);
}
