import type { Listing } from '@heynixie/kernel';
import { toFunctionPath } from '@heynixie/script-replay';
import type { FunctionPath } from '@heynixie/script-replay';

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
export function pickFunctions(listings: readonly Listing[]): PickedFunctions {
  const byPath = Map.groupBy(
    listings.filter((listing) => CALLABLE_PATH.test(formatPath(listing))),
    (listing) => formatPath(listing),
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

function formatPath(listing: Listing): string {
  const path = pickPath(listing);

  return `${path.area}.${path.name}`;
}

// A function goes by its tool's name, so an operation has one name for both: triggers_set is
// triggers.set. One whose tool has no name of its own goes by the operation's name, and so does what a
// connected server brings.
function pickPath(listing: Listing): FunctionPath {
  const name = listing.toolName;
  const hasOwnName = name !== listing.operation.replaceAll(/[.-]/gu, '_') && name.includes('_');

  return listing.isFromOutside || !hasOwnName
    ? toFunctionPath(listing.operation)
    : toFunctionPath(name.replace('_', '.').replaceAll('_', '-'));
}
