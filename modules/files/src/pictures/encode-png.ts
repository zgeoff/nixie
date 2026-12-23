import { promisify } from 'node:util';
import { crc32, deflate } from 'node:zlib';
import { PNG_SIGNATURE } from './constants.ts';
import type { PNGRows } from './read-png-rows.ts';

const deflateBytes = promisify(deflate);

// The rows as a PNG file. The deflate runs off the event loop.
export async function encodePNG(picture: PNGRows): Promise<Uint8Array> {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(picture.width, 0);
  header.writeUInt32BE(picture.height, 4);

  // 8 bits a channel, with red, green, blue and alpha, and no interlacing
  header.set([8, 6, 0, 0, 0], 8);

  const compressed = await deflateBytes(picture.rows, { level: 1 });

  return Buffer.concat([
    PNG_SIGNATURE,
    buildChunk('IHDR', header),
    buildChunk('IDAT', compressed),
    buildChunk('IEND', new Uint8Array(0)),
  ]);
}

function buildChunk(type: string, body: Uint8Array): Uint8Array {
  const chunk = Buffer.alloc(12 + body.byteLength);

  chunk.writeUInt32BE(body.byteLength, 0);
  chunk.write(type, 4, 'latin1');
  chunk.set(body, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + body.byteLength)), 8 + body.byteLength);

  return chunk;
}
