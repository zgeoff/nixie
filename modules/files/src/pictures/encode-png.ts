import { setImmediate } from 'node:timers/promises';
import { promisify } from 'node:util';
import { crc32, deflate } from 'node:zlib';
import { PNG_SIGNATURE } from './constants.ts';
import type { PNGRows } from './read-png-rows.ts';

const deflateBytes = promisify(deflate);

// The length and the type before a chunk's body, and the checksum after it.
const CHUNK_FRAME_BYTES = 12;

// The rows as a PNG file. The deflate runs off the event loop, and the checksums take a megabyte at a
// time.
export async function encodePNG(picture: PNGRows): Promise<Uint8Array> {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(picture.width, 0);
  header.writeUInt32BE(picture.height, 4);

  // 8 bits a channel, with red, green, blue and alpha, and no interlacing
  header.set([8, 6, 0, 0, 0], 8);

  const compressed = await deflateBytes(picture.rows, { level: 1 });

  const parts = listParts(compressed);
  const headerChunk = buildChunk('IHDR', header);
  const endChunk = buildChunk('IEND', new Uint8Array(0));
  const outsideBytes = PNG_SIGNATURE.byteLength + headerChunk.byteLength + endChunk.byteLength;

  const png = Buffer.allocUnsafe(
    outsideBytes + compressed.byteLength + parts.length * CHUNK_FRAME_BYTES,
  );

  png.set(PNG_SIGNATURE, 0);
  png.set(headerChunk, PNG_SIGNATURE.byteLength);

  let writtenTo = PNG_SIGNATURE.byteLength + headerChunk.byteLength;

  for (const part of parts) {
    const chunk = buildChunk('IDAT', part);

    png.set(chunk, writtenTo);

    writtenTo += chunk.byteLength;

    // lets other work run between the parts of a large picture
    await setImmediate();
  }

  png.set(endChunk, writtenTo);

  return png;
}

const CHUNK_BYTES = 1024 * 1024;

function listParts(bytes: Uint8Array): Uint8Array[] {
  return Array.from({ length: Math.ceil(bytes.byteLength / CHUNK_BYTES) }, (_, index) =>
    bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES),
  );
}

function buildChunk(type: string, body: Uint8Array): Uint8Array {
  const chunk = Buffer.alloc(CHUNK_FRAME_BYTES + body.byteLength);

  chunk.writeUInt32BE(body.byteLength, 0);
  chunk.write(type, 4, 'latin1');
  chunk.set(body, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + body.byteLength)), 8 + body.byteLength);

  return chunk;
}
