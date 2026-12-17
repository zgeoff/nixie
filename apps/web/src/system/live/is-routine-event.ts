import type { WireEvent } from '../types.ts';

// A read the owner made to look at nixie, which changes nothing. Reading again on it would make
// each view's own read set off the next one.
export function isRoutineEvent(event: WireEvent): boolean {
  return event.clear['routine'] === true;
}
