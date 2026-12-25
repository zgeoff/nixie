import type { WriteTx } from '@heynixie/kernel';
import { PLACE_SUBJECT_TYPE } from '../constants.ts';
import type { PlaceLevel, PlacesScope } from '../types.ts';

// Turns an entry known or blocked. Each card about the entry was drawn for its old level, so it closes.
export async function writeLevel(
  tx: WriteTx<PlacesScope>,
  placeID: string,
  level: PlaceLevel,
): Promise<void> {
  const subject = { type: PLACE_SUBJECT_TYPE, id: placeID } as const;

  await tx.append({ kind: 'places.changed', subject, clear: { level } });
  await tx.withdrawQuestions(subject);
}
