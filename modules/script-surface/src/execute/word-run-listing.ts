import type { Listing } from '@heynixie/kernel';
import type { PickedFunctions } from '../functions/pick-functions.ts';
import { buildExecuteDescription } from '../operations/build-execute-description.ts';
import type { ExecuteParts } from './types.ts';

const PLAIN_DESCRIPTION = buildExecuteDescription({ abilities: [], example: null });

// Execute as one thread reads it: its description names only what the thread's scripts can call. Words
// of the distribution's own for execute stay as they are.
export function wordRunListing(
  parts: Pick<ExecuteParts, 'abilities' | 'example'>,
  listing: Listing,
  picked: PickedFunctions,
): Listing {
  if (listing.description !== PLAIN_DESCRIPTION) {
    return listing;
  }

  // What a connected server brings does nothing that the distribution can promise.
  const operations = new Set(
    [...picked.functions.values()].filter((one) => !one.isFromOutside).map((one) => one.operation),
  );

  const example = parts.example;

  return {
    ...listing,
    description: buildExecuteDescription({
      abilities: Object.entries(parts.abilities).flatMap(([operation, phrase]) =>
        operations.has(operation) ? [phrase] : [],
      ),
      example: example !== null && operations.has(example.operation) ? example.code : null,
    }),
  };
}
