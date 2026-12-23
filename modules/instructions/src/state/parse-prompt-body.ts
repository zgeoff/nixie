import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { promptBodySchema } from '../schema/prompt-body-schema.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';

const storedVersion = z.object({ body: promptBodySchema });

// The persona or the override that a written or edited version holds, from its sealed payload. It
// throws UnreadableEventError for one that doesn't fit.
export function parsePromptBody(eventKind: string, payload: JsonObject): PromptBody {
  return parseStored(eventKind, storedVersion, payload).body;
}
