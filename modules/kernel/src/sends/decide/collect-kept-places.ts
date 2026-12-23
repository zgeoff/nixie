import { match } from 'ts-pattern';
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
  | { readonly kind: 'started' }

  // The send waited for the user, who then approved these places.
  | { readonly kind: 'held' }
  | { readonly kind: 'approved'; readonly contacts: JudgedImpact['contacts'] | null };

// The places each attempt was allowed, which is as far as a probe goes. A restored send may have gone
// after its copy was made, so its latest ruling counts too, or what the user approved since.
export function collectKeptPlaces(
  records: readonly PlaceRecord[],
  isRestored: boolean,
): readonly ContactPlace[] {
  const kept = new Map<string, ContactPlace>();

  const last: { contacts: JudgedImpact['contacts'] | null } = { contacts: null };

  const keep = (contacts: JudgedImpact['contacts'] | null): void => {
    for (const place of contacts === 'any' || contacts === null ? [] : contacts) {
      kept.set(JSON.stringify([place.origin, place.within]), place);
    }
  };

  for (const record of records) {
    match(record)
      .with({ kind: 'started' }, () => {
        keep(last.contacts);
      })
      .with({ kind: 'ruled', isFound: false }, (ruled) => {
        last.contacts = ruled.contacts;
      })
      .with({ kind: 'ruled', isFound: true }, (found) => {
        if (found.isAllowed) {
          keep(found.contacts);
        }
      })
      .with({ kind: 'held' }, () => {
        last.contacts = null;
      })
      .with({ kind: 'approved' }, (approved) => {
        last.contacts = approved.contacts;
      })
      .exhaustive();
  }

  if (isRestored) {
    keep(last.contacts);
  }

  return [...kept.values()];
}
