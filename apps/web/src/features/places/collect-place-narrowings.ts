import type { ActionRecord } from '../../system/activity/types.ts';
import { pickAskingThreadID } from '../../system/questions/pick-asking-thread-id.ts';
import type { InboxID } from '../../system/types.ts';
import type { PlaceNarrowing } from './types.ts';

// Each block and each removal that the agents of these inboxes made, from nixie's record of its
// actions. One whose words were forgotten has no place left to name.
export function collectPlaceNarrowings(
  records: readonly ActionRecord[],
  inboxIDs: readonly InboxID[],
): readonly PlaceNarrowing[] {
  return records.flatMap((record) => {
    const isRemoved = record.operation === 'places.remove';
    const field = record.summary?.fields.find((shown) => shown.label === 'Place');
    const askingID = pickAskingThreadID(record);

    return (isRemoved || record.operation === 'places.block') &&
      record.result === 'done' &&
      askingID !== null &&
      inboxIDs.includes(askingID) &&
      field !== undefined &&
      'value' in field
      ? [{ key: record.id, atMs: record.atMs, place: field.value, isRemoved }]
      : [];
  });
}
