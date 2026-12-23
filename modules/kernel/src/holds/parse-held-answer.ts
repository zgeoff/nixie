import { parseStored } from '@heynixie/events';
import type { z } from 'zod';
import { ANSWER_HELD, ANSWER_HELD_PAYLOAD } from './constants.ts';

// The one reader of an answer that was held until its work goes on.
export function parseHeldAnswer(payload: unknown): z.output<typeof ANSWER_HELD_PAYLOAD> {
  return parseStored(ANSWER_HELD, ANSWER_HELD_PAYLOAD, payload);
}
