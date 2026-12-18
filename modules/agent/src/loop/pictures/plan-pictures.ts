import { pickPictureCut } from '../../pictures/pick-picture-cut.ts';
import type { PictureLimit } from '../../pictures/pick-picture-cut.ts';
import { renderPicturesCut } from '../../pictures/render-pictures-cut.ts';
import type { LoopRecord } from '../state/types.ts';
import type { OpenedPayloads } from '../turn/types.ts';
import { collectPictures } from './collect-pictures.ts';
import type { RecordPicture } from './collect-pictures.ts';

export interface PicturePlan {
  // The records whose pictures go to the model, by event ID. Any other keeps its markers.
  readonly shown: ReadonlyMap<string, readonly RecordPicture[]>;

  // The messages whose own pictures are more than one request carries.
  readonly oversized: ReadonlySet<string>;

  // What the model is told once older pictures go, by the record that it follows.
  readonly notices: ReadonlyMap<string, string>;
}

interface Entry {
  readonly eventID: string;
  readonly bytes: readonly number[];
  readonly pictures: readonly RecordPicture[];
}

// Which pictures a request over these records carries. The cut moves only as a request goes out, and
// each request left a record, so going through them again gives every earlier request's own answer
// and a later request repeats the bytes of the one before it.
export function planPictures(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  limit: PictureLimit,
): PicturePlan {
  const entries: Entry[] = [];

  const oversized = new Set<string>();
  const notices = new Map<string, string>();

  let from = 0;

  for (const [index, record] of records.entries()) {
    const entry = buildEntry(record, payloads);

    if (entry !== null && record.kind === 'input' && isPastLimit(entry, limit)) {
      oversized.add(entry.eventID);
    } else if (entry !== null) {
      entries.push(entry);
    }

    const next = records[index + 1];

    if (next !== undefined && next.kind !== 'request-started') {
      continue;
    }

    const moved = pickPictureCut(entries, from, limit);

    if (moved > from) {
      const cut = entries.slice(from, moved);

      notices.set(
        record.eventID,
        renderPicturesCut({
          count: cut.flatMap((left) => left.pictures).length,
          isOversized: cut.some((left) => isPastLimit(left, limit)),
        }),
      );

      from = moved;
    }
  }

  return {
    shown: new Map(entries.slice(from).map((entry) => [entry.eventID, entry.pictures])),
    oversized,
    notices,
  };
}

function buildEntry(record: LoopRecord, payloads: OpenedPayloads): Entry | null {
  if (record.kind !== 'input' && record.kind !== 'call-ended') {
    return null;
  }

  const pictures = collectPictures(record, payloads.get(record.eventID));

  return pictures.length === 0
    ? null
    : { eventID: record.eventID, pictures, bytes: pictures.map((picture) => picture.bytes) };
}

function isPastLimit(entry: Entry, limit: PictureLimit): boolean {
  const bytes = entry.bytes.reduce((total, size) => total + size, 0);

  return entry.bytes.length > limit.count || bytes > limit.bytes;
}
