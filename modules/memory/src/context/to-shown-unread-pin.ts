import { SHOWN_UNREAD_PIN_NAMESPACE } from '../constants.ts';

// The shown item of a pinned item that the thread was told would not open at the version.
export function toShownUnreadPin(itemID: string, version: number): string {
  return `${SHOWN_UNREAD_PIN_NAMESPACE}:${itemID}@${version}`;
}
