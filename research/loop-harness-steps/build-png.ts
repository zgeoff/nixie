import { deflateSync } from 'node:zlib';

// Builds a PNG of one colour, in base64, so each row has images it made itself. The seed picks the
// colour, so 2 seeds give 2 files with different bytes.
export function buildPNG(seed: number, side: number): string {
  const row = Buffer.alloc(1 + side * 3);

  for (let x = 0; x < side; x += 1) {
    row[1 + x * 3] = (seed * 53) % 256;
    row[2 + x * 3] = (seed * 101 + (seed >> 8) * 91) % 256;
    row[3 + x * 3] = (seed * 197) % 256;
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    buildChunk('IHDR', header),
    buildChunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: side }, () => row)))),
    buildChunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

function buildChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const frame = Buffer.alloc(8 + body.length);
  frame.writeUInt32BE(data.length, 0);
  body.copy(frame, 4);
  frame.writeUInt32BE(Bun.hash.crc32(body), 4 + body.length);

  return frame;
}
