import { promisify } from 'node:util';
import { crc32, deflate } from 'node:zlib';
import { PNG_SIGNATURE } from './constants.ts';
import type { PNGPixels } from './types.ts';

export async function encodePNG(pixels: PNGPixels): Promise<Uint8Array<ArrayBuffer>> {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(pixels.width, 0);
  header.writeUInt32BE(pixels.height, 4);
  header.set([8, 6, 0, 0, 0], 8);

  // a large picture takes over 100 ms to compress, so this runs off the event loop
  const compressed = await promisify(deflate)(buildUnfilteredRows(pixels));

  const png = Buffer.concat([
    PNG_SIGNATURE,
    buildChunk('IHDR', header),
    buildChunk('IDAT', compressed),
    buildChunk('IEND', new Uint8Array(0)),
  ]);

  return new Uint8Array(png);
}

// Each row of a PNG starts with the byte of its filter, and 0 means the row has none.
function buildUnfilteredRows(pixels: PNGPixels): Uint8Array {
  const stride = pixels.width * 4;
  const rows = Buffer.alloc((stride + 1) * pixels.height);

  for (let row = 0; row < pixels.height; row += 1) {
    rows.set(pixels.rgba.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
  }

  return rows;
}

function buildChunk(type: string, body: Uint8Array): Uint8Array {
  const chunk = Buffer.alloc(12 + body.byteLength);

  chunk.writeUInt32BE(body.byteLength, 0);
  chunk.write(type, 4, 'ascii');
  chunk.set(body, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + body.byteLength)), 8 + body.byteLength);

  return chunk;
}
