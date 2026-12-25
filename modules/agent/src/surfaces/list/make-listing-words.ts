import type { Listing } from '@heynixie/kernel';
import type { WordingOptions, WordsHost } from '../types.ts';
import { createToolWords } from './create-tool-words.ts';

const NOTHING_LISTED = { findListing: () => null };

// Words a list of operations for a feature that shows them itself, such as the functions of a script. A
// sentence that names another operation's tool is there while that operation is in the same list. An
// operation whose tool name belongs to another one is left out, as it is among the regular tools.
export function makeListingWords(
  host: Pick<WordsHost, 'findOperation'>,
  options: Pick<WordingOptions, 'toolWording'>,
): (listings: readonly Listing[]) => readonly Listing[] {
  // Whatever lists the tools reports a name that is taken.
  const tools = createToolWords({ findOperation: host.findOperation, log: () => {} }, options);

  return (listings) => {
    const named = listings.filter((listing) => tools.word(listing, NOTHING_LISTED) !== null);

    const byOperation = new Map(named.map((listing) => [listing.operation, listing]));

    const listed = { findListing: (name: string) => byOperation.get(name) ?? null };

    return named.flatMap((listing) => tools.word(listing, listed) ?? []);
  };
}
