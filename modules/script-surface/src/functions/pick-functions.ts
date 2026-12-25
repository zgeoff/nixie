import type { Listing } from '@heynixie/kernel';
import { toFunctionPath } from '@heynixie/script-replay';

// Two operations that a script would find under one name, so it finds neither.
interface FunctionClash {
  readonly path: string;
  readonly operations: readonly string[];
}

export interface PickedFunctions {
  // By the path that a script writes, such as garden.openDoor.
  readonly functions: ReadonlyMap<string, Listing>;
  readonly clashes: readonly FunctionClash[];
}

// A connected server may give a tool a name that JavaScript can't write after a dot, such as 2fa.
const CALLABLE_PATH = /^[a-z]\w*\.[a-z_]\w*$/iu;

// What a script finds on nixie, of the operations that its thread may use.
export function pickFunctions(
  listings: readonly Listing[],
  hiddenOperations: readonly string[],
): PickedFunctions {
  const byPath = Map.groupBy(
    listings.filter(
      (listing) =>
        !hiddenOperations.includes(listing.operation) &&
        !listing.operation.startsWith('scripts.') &&
        CALLABLE_PATH.test(formatFunctionPath(listing.operation)),
    ),
    (listing) => formatFunctionPath(listing.operation),
  );

  const sorted = [...byPath].toSorted(([first], [second]) => (first < second ? -1 : 1));

  return {
    functions: new Map(
      sorted.flatMap(([path, found]) => {
        const [only] = found;

        return only === undefined || found.length > 1 ? [] : [[path, only] as const];
      }),
    ),
    clashes: sorted
      .filter(([, found]) => found.length > 1)
      .map(([path, found]) => ({ path, operations: found.map((listing) => listing.operation) })),
  };
}

function formatFunctionPath(operation: string): string {
  const path = toFunctionPath(operation);

  return `${path.area}.${path.name}`;
}
