import { ALL_PINS_SHOWN, SHOWN_PIN_NAMESPACE, SHOWN_UNREAD_PIN_NAMESPACE } from '../constants.ts';
import type { ToldPin } from '../inputs/context-input.ts';

const SHOWN_PIN = new RegExp(
  `^(?<namespace>${SHOWN_PIN_NAMESPACE}|${SHOWN_UNREAD_PIN_NAMESPACE}):(?<itemID>[^@]+)@(?<version>\\d+)$`,
  'u',
);

// The pins that the next request tells of, at version 0 for one that is pinned no more, or null when it holds no block that told of them all.
// The shown items come in the order the thread read them, so the newest of an item holds.
export function pickToldPins(givenItems: readonly string[]): readonly ToldPin[] | null {
  const toldIndex = givenItems.lastIndexOf(ALL_PINS_SHOWN);

  if (toldIndex === -1) {
    return null;
  }

  const pins = new Map<string, ToldPin>();

  for (const shownItem of givenItems.slice(toldIndex + 1)) {
    const groups = SHOWN_PIN.exec(shownItem)?.groups;

    if (groups !== undefined) {
      const itemID = groups['itemID'] ?? '';
      const isUnread = groups['namespace'] === SHOWN_UNREAD_PIN_NAMESPACE;

      pins.set(itemID, {
        itemID,
        version: Number(groups['version']),
        ...(isUnread ? { isUnread } : {}),
      });
    }
  }

  return [...pins.values()];
}
