import { Readable } from 'node:stream';
import { createInflate } from 'node:zlib';
import invariant from 'tiny-invariant';
import { BYTES_PER_PIXEL } from './constants.ts';
import { parsePNG } from './parse-png.ts';
import type { PictureSize, PixelBox } from './pick-pixel-box.ts';

// The pixels of one box, each row led by the byte of its filter, as a PNG holds them.
export interface PNGRows {
  readonly width: number;
  readonly height: number;
  readonly rows: Uint8Array;
}

const READ_BYTES = 1024 * 1024;

// Reads the box out of a PNG that Bun wrote with no filter on its rows. The rows come a megabyte at a
// time and stop after the box, so a picture of 25 million pixels never holds the event loop and is never
// in memory a second time.
export async function readPNGRows(
  png: Uint8Array,
  pickBox: (size: PictureSize) => PixelBox,
): Promise<PNGRows> {
  const parsed = parsePNG(png);
  const box = pickBox(parsed.size);
  const stride = parsed.size.width * BYTES_PER_PIXEL + 1;

  const rows = new Uint8Array((box.width * BYTES_PER_PIXEL + 1) * box.height);

  const endsAt = (box.top + box.height) * stride;

  const inflated: AsyncIterable<unknown> = Readable.from(listBatches(parsed.compressed)).pipe(
    createInflate({ chunkSize: READ_BYTES }),
  );

  let readTo = 0;

  for await (const chunk of inflated) {
    invariant(chunk instanceof Uint8Array, 'an inflate gives bytes');
    copyRows({ box, stride, rows }, chunk, readTo);

    readTo += chunk.byteLength;

    if (readTo >= endsAt) {
      break;
    }
  }

  if (readTo < endsAt) {
    throw new Error('the picture ends before its last row');
  }

  return { width: box.width, height: box.height, rows };
}

// Bun writes a chunk of 8 KB at a time. Joined, they take far fewer turns of the inflate.
function* listBatches(parts: readonly Uint8Array[]): Generator<Uint8Array> {
  let batch: Uint8Array[] = [];
  let batchBytes = 0;

  for (const part of parts) {
    batch.push(part);

    batchBytes += part.byteLength;

    if (batchBytes >= READ_BYTES) {
      yield Buffer.concat(batch);
      batch = [];
      batchBytes = 0;
    }
  }

  yield Buffer.concat(batch);
}

interface RowTarget {
  readonly box: PixelBox;
  readonly stride: number;
  readonly rows: Uint8Array;
}

// Copies what the chunk, which starts at chunkAt in the inflated bytes, holds of the box's rows.
function copyRows(target: RowTarget, chunk: Uint8Array, chunkAt: number): void {
  const box = target.box;
  const stride = target.stride;
  const pixelBytes = box.width * BYTES_PER_PIXEL;
  const chunkEnd = chunkAt + chunk.byteLength;
  const firstRow = Math.max(box.top, Math.floor(chunkAt / stride));
  const lastRow = Math.min(box.top + box.height, Math.ceil(chunkEnd / stride));

  for (let row = firstRow; row < lastRow; row += 1) {
    const rowAt = row * stride;

    if (rowAt >= chunkAt && rowAt < chunkEnd && chunk[rowAt - chunkAt] !== 0) {
      throw new Error('a row of the picture is filtered');
    }

    const pixelsAt = rowAt + 1 + box.left * BYTES_PER_PIXEL;
    const from = Math.max(chunkAt, pixelsAt);
    const to = Math.min(chunkEnd, pixelsAt + pixelBytes);

    if (from < to) {
      target.rows.set(
        chunk.subarray(from - chunkAt, to - chunkAt),
        (row - box.top) * (pixelBytes + 1) + 1 + from - pixelsAt,
      );
    }
  }
}
