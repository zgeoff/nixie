import { writePlaceLevelInTransaction } from '@heynixie/definitions';
import type { Definitions, Log } from '@heynixie/log/records';
import type { PlaceContext } from '@heynixie/policy/place';

// The write context of the places directory for a test: the in-force seed is left out, and a change
// of a level edits the place rules in the log as the server does.
export function buildTestPlaceContext(
  log: Log,
  definitions: () => Definitions,
  runInForce: PlaceContext['runInForce'] = () => Promise.resolve(),
): PlaceContext {
  const writing = { log, definitions, runInForce };

  return {
    ...writing,
    writeLevel: (tx, write) => writePlaceLevelInTransaction(tx, writing, write),
  };
}
