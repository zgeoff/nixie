import { PIN_MARK_NAMESPACE } from '../constants.ts';

// The mark of an item that the thread was told is pinned, at the version it read, or pinned no more, at 0.
export function toPinMark(itemID: string, version: number): string {
  return `${PIN_MARK_NAMESPACE}:${itemID}@${version}`;
}
