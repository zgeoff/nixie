import { SHOWN_MEMORY_NAMESPACE } from '../constants.ts';

// The shown item of one memory line in a turn's context: the item and the version the line holds, under
// memory's own namespace, so the loop can say which versions the next request still carries.
export function toShownMemory(itemID: string, version: number): string {
  return `${SHOWN_MEMORY_NAMESPACE}:${itemID}@${version}`;
}
