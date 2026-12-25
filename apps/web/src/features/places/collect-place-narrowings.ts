import type { ActionRecord } from '../../system/activity/types.ts';
import { CONVERSATION_THREAD_ID } from './constants.ts';
import type { PlaceNarrowing } from './types.ts';

// Each block and each removal the assistant made in the conversation, from nixie's record of its
// actions. One whose words were forgotten has no place left to name.
export function collectPlaceNarrowings(
  records: readonly ActionRecord[],
): readonly PlaceNarrowing[] {
  return records.flatMap((record) => {
    const isRemoved = record.operation === 'places.remove';
    const field = record.summary?.fields.find((shown) => shown.label === 'Place');

    return (isRemoved || record.operation === 'places.block') &&
      record.result === 'done' &&
      record.cause.some((subject) => subject.id === CONVERSATION_THREAD_ID) &&
      field !== undefined &&
      'value' in field
      ? [{ key: record.id, atMs: record.atMs, place: field.value, isRemoved }]
      : [];
  });
}
