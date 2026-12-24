import type { PictureLimit } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import { buildPictureTally } from './build-picture-tally.ts';

// The pictures that a request would carry for one record. A forgotten record has no words left for a
// picture to go with, and neither has a tool use that never ended.
export function buildRecordTally(record: LoopRecord): PictureLimit {
  const isCarrying =
    !record.erased &&
    ((record.kind === 'input' && !record.wake) ||
      (record.kind === 'tool-use-ended' && record.outcome !== 'stopped'));

  return isCarrying ? buildPictureTally(record) : { count: 0, bytes: 0 };
}
