import type { Listing } from '@heynixie/kernel';
import type { WordingOptions, WordsHost } from '../types.ts';
import { createToolWords } from './create-tool-words.ts';

// Words a list of operations for a feature that shows them itself, such as the functions of a script. A
// sentence that names another operation's tool is there while that operation is in the same list. An
// operation whose tool name belongs to another one keeps its own words, since no tool is made of it.
export function makeListingWords(
  host: Pick<WordsHost, 'findOperation'>,
  options: Pick<WordingOptions, 'toolWording'>,
): (listings: readonly Listing[]) => readonly Listing[] {
  // The regular tools report a name that is taken.
  const tools = createToolWords({ findOperation: host.findOperation, log: () => {} }, options);

  return (listings) => {
    const byOperation = new Map(listings.map((listing) => [listing.operation, listing]));

    const listed = { findListing: (name: string) => byOperation.get(name) ?? null };

    return listings.map((listing) => tools.word(listing, listed) ?? listing);
  };
}
