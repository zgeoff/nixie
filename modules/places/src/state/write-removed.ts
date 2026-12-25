import type { WriteTx } from '@heynixie/kernel';
import { PLACE_SUBJECT_TYPE } from '../constants.ts';
import type { PlacesScope } from '../types.ts';

export async function writeRemoved(tx: WriteTx<PlacesScope>, placeID: string): Promise<void> {
  const subject = { type: PLACE_SUBJECT_TYPE, id: placeID } as const;

  await tx.append({ kind: 'places.removed', subject });
  await tx.withdrawQuestions(subject);
}
