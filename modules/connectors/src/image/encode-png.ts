import { promisify } from 'node:util';
import { crc32, deflate } from 'node:zlib';
import type { PngPixels } from './read-png-pixels';

const pngSignature = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

export async function encodePng(pixels: PngPixels): Promise<Uint8Array> {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(pixels.width, 0);
  header.writeUInt32BE(pixels.height, 4);
  header.set([8, 6, 0, 0, 0], 8);

  // a large picture takes over 100 ms to compress, so this runs off the event loop
  const compressed = await promisify(deflate)(buildUnfilteredRows(pixels));

  return Buffer.concat([
    pngSignature,
    buildChunk('IHDR', header),
    buildChunk('IDAT', compressed),
    buildChunk('IEND', new Uint8Array(0)),
  ]);
}

// Each row of a PNG starts with the byte of its filter, and 0 means the row has none.
function buildUnfilteredRows(pixels: PngPixels): Uint8Array {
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
