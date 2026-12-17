import { CONTEXT_MARK_NAMESPACE } from '../constants.ts';

// The mark of one memory line in a turn's context: the item and the version the line holds, under
// memory's own namespace, so the loop can say which versions the next request still carries.
export function toContextMark(itemID: string, version: number): string {
  return `${CONTEXT_MARK_NAMESPACE}:${itemID}@${version}`;
}
