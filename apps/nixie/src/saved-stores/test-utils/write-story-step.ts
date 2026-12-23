import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import type { StoryNixie } from './types.ts';

const answer = z.looseObject({ kind: z.string() });

// Acts, and returns the answer. It throws when the answer's kind isn't the one given, because an
// operation that answers not-found or stale wrote nothing, and the story would miss its events.
export async function writeStoryStep(
  nixie: Pick<StoryNixie, 'act'>,
  kind: string,
  operation: string,
  input: JsonObject,
): Promise<JsonValue> {
  const output = await nixie.act(operation, input);

  const got = answer.parse(output).kind;

  if (got !== kind) {
    throw new Error(`${operation} answered ${got}, and the story needs ${kind}`);
  }

  return output;
}
