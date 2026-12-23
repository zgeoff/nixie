import type { ContactPlace, JudgedImpact } from '../../types.ts';

// What the log keeps of a send and its action, oldest first.
export type PlaceRecord =
  | {
      readonly kind: 'ruled';
      readonly isAllowed: boolean;

      // It ruled on a place that an attempt found, in place of the action's own.
      readonly isFound: boolean;

      // Null for a ruling that kept none, such as one an older nixie wrote.
      readonly contacts: JudgedImpact['contacts'] | null;
    }
  | { readonly kind: 'started' };

// The places each attempt was allowed, which is as far as a probe goes, or null when nothing kept
// them. A restored send may have gone after its copy was made, so its latest ruling counts too.
export function collectKeptPlaces(
  records: readonly PlaceRecord[],
  isRestored: boolean,
): readonly ContactPlace[] | null {
  const kept = new Map<string, ContactPlace>();

  let latest: JudgedImpact['contacts'] | null = null;
  let isKnown = false;

  const keep = (contacts: JudgedImpact['contacts'] | null): void => {
    isKnown ||= contacts !== null;

    for (const place of contacts === 'any' || contacts === null ? [] : contacts) {
      kept.set(JSON.stringify([place.origin, place.within]), place);
    }
  };

  for (const record of records) {
    if (record.kind === 'started') {
      keep(latest);
    } else if (!record.isFound) {
      latest = record.contacts;
    } else if (record.isAllowed) {
      keep(record.contacts);
    }
  }

  if (isRestored) {
    keep(latest);
  }

  return isKnown ? [...kept.values()] : null;
}
