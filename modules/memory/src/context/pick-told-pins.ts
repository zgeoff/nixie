import { PINS_TOLD_MARK, PIN_MARK_NAMESPACE, UNREAD_PIN_MARK_NAMESPACE } from '../constants.ts';
import type { ToldPin } from '../inputs/context-input.ts';

const PIN_MARK = new RegExp(
  `^(?<namespace>${PIN_MARK_NAMESPACE}|${UNREAD_PIN_MARK_NAMESPACE}):(?<itemID>[^@]+)@(?<version>\\d+)$`,
  'u',
);

// The items that the next request says are pinned, or null when it holds no block that told of them all.
// The marks come in the order the thread read them, so the newest of an item holds.
export function pickToldPins(givenMarks: readonly string[]): readonly ToldPin[] | null {
  const toldIndex = givenMarks.lastIndexOf(PINS_TOLD_MARK);

  if (toldIndex === -1) {
    return null;
  }

  const pins = new Map<string, ToldPin>();

  for (const mark of givenMarks.slice(toldIndex + 1)) {
    const groups = PIN_MARK.exec(mark)?.groups;

    if (groups !== undefined) {
      const itemID = groups['itemID'] ?? '';
      const isUnread = groups['namespace'] === UNREAD_PIN_MARK_NAMESPACE;

      pins.set(itemID, {
        itemID,
        version: Number(groups['version']),
        ...(isUnread ? { isUnread } : {}),
      });
    }
  }

  return [...pins.values()].filter((pin) => pin.version > 0);
}
