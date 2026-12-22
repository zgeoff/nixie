import { UNREAD_PIN_MARK_NAMESPACE } from '../constants.ts';

// The mark of a pinned item that the thread was told would not open at the version.
export function toUnreadPinMark(itemID: string, version: number): string {
  return `${UNREAD_PIN_MARK_NAMESPACE}:${itemID}@${version}`;
}
