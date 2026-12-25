import type { WriteTx } from '@heynixie/kernel';
import { PLACE_SUBJECT_TYPE } from '../constants.ts';
import type { PlaceAddedBy, PlaceKind, PlaceLevel, PlacesScope } from '../types.ts';

export interface NewEntry {
  readonly kind: PlaceKind;
  readonly text: string;
  readonly level: PlaceLevel;
  readonly name: string | null;
  readonly addedBy: PlaceAddedBy;
}

// Puts a place on the list and gives its ID.
export async function writeEntry(tx: WriteTx<PlacesScope>, entry: NewEntry): Promise<string> {
  const subject = tx.newSubject(PLACE_SUBJECT_TYPE);

  await tx.append({
    kind: 'places.added',
    subject,
    clear: {
      kind: entry.kind,
      level: entry.level,
      key: tx.fingerprint(entry.text),
      addedBy: entry.addedBy,
    },
    copies: [],
    payload: { place: entry.text, name: entry.name },
  });

  return subject.id;
}
