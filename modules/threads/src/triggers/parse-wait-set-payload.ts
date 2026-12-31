import { parseStored } from '@heynixie/kernel';
import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { WAIT_KINDS } from '../constants.ts';

const storedPayload = z.object({
  // Read as it came, since a copy would lose a key such as __proto__, which a trigger may take.
  match: z.custom<JsonValue>().optional(),
  note: z.string().exactOptional(),
});

interface WaitSetPayload {
  readonly match: JsonValue;
  readonly note: string | null;
}

// The one reader of what a wait asks for. The trigger that the wait names checks the match, a missing
// one too, so a wait it can't take is marked broken and the other waits go on.
export function parseWaitSetPayload(payload: unknown): WaitSetPayload {
  const stored = parseStored(WAIT_KINDS.set, storedPayload, payload);

  return { match: stored.match ?? null, note: stored.note ?? null };
}
