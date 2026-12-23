import type { PictureLimit } from '../../types.ts';
import { isWithinPictureLimit } from './is-within-picture-limit.ts';

// A record whose pictures the requests still carry, oldest first.
export interface PictureRecord {
  readonly eventID: string;
  readonly tally: PictureLimit;
}

export interface PictureCut {
  // The records whose pictures go on.
  readonly kept: readonly PictureRecord[];

  // How many pictures the cut leaves out.
  readonly leftOut: number;

  // The newest record whose own pictures pass the limit, when the cut leaves one out.
  readonly oversizedID: string | null;
}

// null while the pictures fit the limit. Past it, the newest records whose pictures come to half of each
// limit stay, and always the newest record, unless its own pictures pass the limit. Cutting down to half
// leaves room for many more pictures before the next cut, and each cut costs a prompt cache.
export function pickPictureCut(
  records: readonly PictureRecord[],
  limit: PictureLimit,
): PictureCut | null {
  if (isWithinPictureLimit(buildSum(records), limit)) {
    return null;
  }

  const oversizedIndex = records.findLastIndex(
    (record) => !isWithinPictureLimit(record.tally, limit),
  );

  const later = records.slice(oversizedIndex + 1);
  const kept = pickNewest(later, { count: limit.count / 2, bytes: limit.bytes / 2 });

  return {
    kept,
    leftOut: buildSum(records).count - buildSum(kept).count,
    oversizedID: records[oversizedIndex]?.eventID ?? null,
  };
}

function buildSum(records: readonly PictureRecord[]): PictureLimit {
  return {
    count: records.reduce((total, record) => total + record.tally.count, 0),
    bytes: records.reduce((total, record) => total + record.tally.bytes, 0),
  };
}

// The newest records that come to the half together, and at least the newest one.
function pickNewest(
  records: readonly PictureRecord[],
  half: PictureLimit,
): readonly PictureRecord[] {
  let start = Math.max(records.length - 1, 0);

  while (start > 0 && isWithinPictureLimit(buildSum(records.slice(start - 1)), half)) {
    start -= 1;
  }

  return records.slice(start);
}
