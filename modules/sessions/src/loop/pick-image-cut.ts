import type { ImageTally } from '../types';

// A record of the transcript that holds images: its sequence, and the base64 bytes of each image,
// in the order of its image blocks.
export interface RecordImages {
  readonly record: number;
  readonly bytes: readonly number[];
}

// The newest images record of the transcript: the first record whose images still go to the model.
export interface EarlierCut {
  readonly from: number;
}

// An image that a new images record leaves out: the record that holds it and its place there.
export interface CutImage {
  readonly record: number;
  readonly place: number;
}

export interface ImageCut {
  readonly from: number;

  // the images that the new record marks, beyond those the earlier record marked
  readonly images: readonly CutImage[];

  // true when the cut leaves out a record whose images alone pass the limit
  readonly isOversized: boolean;
}

// Null while the images sent fit the limit. Past it, `from` keeps the newest records whose images
// come to half of each limit or less, and always the newest image's record, unless its images alone
// pass the limit. The images before an earlier cut already reach the model as markers.
export function pickImageCut(
  records: readonly RecordImages[],
  earlier: EarlierCut | null,
  limit: ImageTally,
): ImageCut | null {
  const sent = records.filter((entry) => earlier === null || entry.record >= earlier.from);
  const oversized = sent.findLast((entry) => !isWithin(sumImages([entry]), limit));

  if (isWithin(sumImages(sent), limit)) {
    return null;
  }

  const half = { count: limit.count / 2, bytes: limit.bytes / 2 };
  const kept = sent.filter((entry) => oversized === undefined || entry.record > oversized.record);

  const from =
    oversized !== undefined && kept.length === 0 ? oversized.record + 1 : pickFrom(kept, half);

  const images = sent.filter((entry) => entry.record < from).flatMap((entry) => listImages(entry));

  return images.length === 0 ? null : { from, images, isOversized: oversized !== undefined };
}

function isWithin(tally: ImageTally, limit: ImageTally): boolean {
  return tally.count <= limit.count && tally.bytes <= limit.bytes;
}

function sumImages(records: readonly RecordImages[]): ImageTally {
  return records.reduce(
    (tally, entry) => ({
      count: tally.count + entry.bytes.length,
      bytes: tally.bytes + entry.bytes.reduce((total, bytes) => total + bytes, 0),
    }),
    { count: 0, bytes: 0 },
  );
}

// the oldest record from which the images on come to the half, never past the newest image's record
function pickFrom(sent: readonly RecordImages[], half: ImageTally): number {
  const newest = sent.length - 1;
  let from = sent[newest]?.record ?? 0;

  for (let index = newest - 1; index >= 0; index -= 1) {
    const entry = sent[index];

    if (entry === undefined || !isWithin(sumImages(sent.slice(index)), half)) {
      break;
    }

    from = entry.record;
  }

  return from;
}

function listImages(entry: RecordImages): readonly CutImage[] {
  return entry.bytes.map((_bytes, place) => ({ record: entry.record, place }));
}
