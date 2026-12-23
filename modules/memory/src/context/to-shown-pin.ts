import { SHOWN_PIN_NAMESPACE } from '../constants.ts';

// The shown item for an item that the thread was told is pinned, at the version it read, or pinned no more, at 0.
export function toShownPin(itemID: string, version: number): string {
  return `${SHOWN_PIN_NAMESPACE}:${itemID}@${version}`;
}
