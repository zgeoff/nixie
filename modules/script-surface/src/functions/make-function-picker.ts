import type { Listing } from '@heynixie/kernel';
import { pickFunctions } from './pick-functions.ts';
import type { PickedFunctions } from './pick-functions.ts';

// What a script finds on nixie, of the operations that a thread is offered.
export type FunctionPicker = (listings: readonly Listing[]) => PickedFunctions;

export interface PickerParts {
  readonly listHiddenOperations: () => readonly string[];

  // The listings under the names and the words that the distribution gives their tools.
  readonly wordListings: (listings: readonly Listing[]) => readonly Listing[];
}

// One rule for the list, the help, the check of a script and its calls, so they never disagree. What a
// script may not call goes first, so no words name it.
export function makeFunctionPicker(parts: PickerParts): FunctionPicker {
  return (listings) => {
    const hidden = parts.listHiddenOperations();

    const callable = listings.filter(
      (listing) => !hidden.includes(listing.operation) && !listing.operation.startsWith('scripts.'),
    );

    return pickFunctions(parts.wordListings(callable));
  };
}
