import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { ANSWER_KEPT_KIND } from '../suggest/constants.ts';

const storedAnswer = z.object({ choice: z.enum(['approve', 'reject']), answeredAtMs: z.int() });

type AnswerClear = z.output<typeof storedAnswer>;

// The one reader of what you answered, and when.
export function parseAnswerClear(clear: JsonObject): AnswerClear {
  return parseStored(ANSWER_KEPT_KIND, storedAnswer, clear);
}
