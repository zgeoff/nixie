import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import type { TaskParts } from '../types.ts';

export type AskedPlaces =
  | { readonly kind: 'parsed'; readonly places: readonly string[] | undefined }
  | InvalidInput;

// The places a call names, each in the one form that rules compare, which is the form that is kept,
// shown and checked from here on. undefined when the call names none.
export function parseAskedPlaces(
  parts: Pick<TaskParts, 'options'>,
  asked: readonly string[] | undefined,
): AskedPlaces {
  if (asked === undefined || asked.length === 0) {
    return { kind: 'parsed', places: asked };
  }

  const parsed = parts.options.rules?.parsePlaces(asked);

  if (parsed === undefined) {
    return invalid(
      ['places'],
      'leave places out, because nixie has no rules to hold a task to them',
    );
  }

  return parsed.kind === 'parsed' ? parsed : invalid(['places'], parsed.sentence);
}
