import { withWriteTransaction } from '@heynixie/log/records';
import type { Log } from '@heynixie/log/records';
import type { PlaceKeyFault } from './check-place-key';
import { formatPlaceKey } from './format-place-key';
import { parsePlace } from './parse-place';
import type { PlaceWriteContext } from './place-context';
import { readPlaces } from './read-places';
import type { PlaceAddedBy, PlaceKey } from './types';
import { writePlaceAddedInTransaction } from './write-place-added';

export interface PlaceMark {
  readonly destination: string;
  readonly name: string | null;
  readonly addedBy: Extract<PlaceAddedBy, 'you' | 'proposal'>;
}

export type PlaceMarkResult =
  | {
      readonly status: 'marked';
      readonly placeID: string;
      readonly shortID: string;
      readonly isNew: boolean;
    }
  | { readonly status: 'refused'; readonly fault: PlaceKeyFault | 'key_held' | 'unreadable' };

// Marks a destination as a known place: the entry of its exact key, marked known. A key that an
// entry holds already changes nothing and answers with that entry.
export function writePlaceMarked(
  context: PlaceWriteContext,
  mark: PlaceMark,
): Promise<PlaceMarkResult> {
  const key = toMarkKey(mark.destination);

  if (key === null) {
    return Promise.resolve({ status: 'refused', fault: 'unreadable' });
  }

  return withWriteTransaction(context.log.writer, async (tx): Promise<PlaceMarkResult> => {
    const added = await writePlaceAddedInTransaction(tx, context, {
      key,
      mark: 'known',
      name: mark.name,
      addedBy: mark.addedBy,
    });

    if (added.status === 'added') {
      return { status: 'marked', placeID: added.placeID, shortID: added.shortID, isNew: true };
    }

    if (added.fault !== 'key_held') {
      return { status: 'refused', fault: added.fault };
    }

    const inTransaction: Log = { ...context.log, writer: { ...context.log.writer, db: tx } };
    const keyText = formatPlaceKey(key);

    const stored = await readPlaces(inTransaction);

    const held = stored.find(
      (place) => place.key.kind === key.kind && formatPlaceKey(place.key) === keyText,
    );

    return held === undefined
      ? { status: 'refused', fault: 'key_held' }
      : { status: 'marked', placeID: held.placeID, shortID: held.shortID, isNew: false };
  });
}

// The place a destination names, as an exact key.
function toMarkKey(destination: string): PlaceKey | null {
  const parsed = parsePlace(destination);

  if (parsed === null) {
    return null;
  }

  return parsed.kind === 'site' ? { ...parsed, subdomains: false } : parsed;
}
