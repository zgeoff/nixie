import type { PictureLimit } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import { buildPictureTally } from './build-picture-tally.ts';
import { isWithinPictureLimit } from './is-within-picture-limit.ts';

// Whether the files that came with one message of the turn pass the limit alone. The pictures that a feature
// shows, such as those of a late result, never fail a turn, since nobody can send fewer.
export function hasTooManyPictures(turn: readonly LoopRecord[], limit: PictureLimit): boolean {
  return turn.some(
    (record) =>
      record.kind === 'input' &&
      !record.wake &&
      !record.erased &&
      !isWithinPictureLimit(buildPictureTally({ files: record.files ?? [] }), limit),
  );
}
