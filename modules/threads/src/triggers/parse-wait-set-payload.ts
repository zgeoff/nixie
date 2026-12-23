import { parseStored } from '@heynixie/kernel';
import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { WAIT_KINDS } from '../constants.ts';

const jsonValue: z.ZodType<JsonValue> = z.json();
const storedPayload = z.object({ match: jsonValue });

interface WaitSetPayload {
  readonly match: JsonValue;
}

// The one reader of what a wait asks for. The trigger that the wait names checks the match itself.
export function parseWaitSetPayload(payload: unknown): WaitSetPayload {
  return parseStored(WAIT_KINDS.set, storedPayload, payload);
}
