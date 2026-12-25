import type { Listing } from '@heynixie/kernel';
import type { PickedFunctions } from '../functions/pick-functions.ts';
import { buildExecuteDescription } from '../operations/build-execute-description.ts';

const PLAIN_DESCRIPTION = buildExecuteDescription({ abilities: [], canFindNotes: false });

// Execute as one thread reads it: its description names only what the thread's scripts can call. Words
// of the distribution's own for execute stay as they are.
export function wordRunListing(
  listing: Listing,
  picked: PickedFunctions,
  abilities: Readonly<Record<string, string>>,
): Listing {
  if (listing.description !== PLAIN_DESCRIPTION) {
    return listing;
  }

  const operations = new Set([...picked.functions.values()].map((one) => one.operation));

  return {
    ...listing,
    description: buildExecuteDescription({
      abilities: Object.entries(abilities).flatMap(([operation, phrase]) =>
        operations.has(operation) ? [phrase] : [],
      ),
      canFindNotes: picked.functions.get('notebook.find')?.isFromOutside === false,
    }),
  };
}
