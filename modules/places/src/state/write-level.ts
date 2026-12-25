import type { WriteTx } from '@heynixie/kernel';
import { PLACE_SUBJECT_TYPE } from '../constants.ts';
import type { PlaceLevel, PlacesScope } from '../types.ts';

// Turns an entry known or blocked. Each card that acts on the entry itself, such as one that lifts its
// block, was drawn for its old level, so it closes. A proposal stays open, and is drawn again.
export async function writeLevel(
  tx: WriteTx<PlacesScope>,
  placeID: string,
  level: PlaceLevel,
): Promise<void> {
  const subject = { type: PLACE_SUBJECT_TYPE, id: placeID } as const;

  await tx.append({ kind: 'places.changed', subject, clear: { level } });
  await tx.withdrawQuestions(subject);
}
