import { systemClock } from '@zgeoff/std';
import type { Nixie } from './assemble-nixie.ts';
import { buildNixie } from './build-nixie.ts';
import { LISTED_ACTORS } from './constants.ts';
import { systemIDs } from './system-ids.ts';

// The distribution before any installation exists, for reading what it holds, such as its tables,
// operations and tools. It never starts.
export function buildListedNixie(): Nixie {
  return buildNixie(LISTED_ACTORS, {
    homeZone: 'UTC',
    clock: systemClock,
    ids: systemIDs,
    log: () => {},
  });
}
