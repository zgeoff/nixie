import { deflateSync } from 'node:zlib';
import { buildPNGChunk } from './build-png-chunk.ts';
import type { TestPictureSize } from './encode-test-picture.ts';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Builds an RGB PNG of noise, which no encode can compress, so a test can reach a byte limit at a
// size it chooses. The same size always gives the same noise.
export function buildNoisePNG(size: TestPictureSize): Uint8Array {
  const header = Buffer.alloc(13);
  const rowBytes = size.width * 3 + 1;
  const rows = Buffer.alloc(rowBytes * size.height);
  const noise = { state: 0x9e_37_79_b9 };

  header.writeUInt32BE(size.width, 0);
  header.writeUInt32BE(size.height, 4);
  header.set([8, 2, 0, 0, 0], 8);

  for (let row = 0; row < size.height; row += 1) {
    for (let at = 1; at < rowBytes; at += 1) {
      noise.state = stepXorshift(noise.state);
      rows[row * rowBytes + at] = noise.state & 0xff;
    }
  }

  return Buffer.concat([
    PNG_SIGNATURE,
    buildPNGChunk('IHDR', header),
    buildPNGChunk('IDAT', deflateSync(rows, { level: 0 })),
    buildPNGChunk('IEND', new Uint8Array()),
  ]);
}

// One step of a 32-bit xorshift, whose low bytes pass for noise to a compressor.
function stepXorshift(state: number): number {
  const first = state ^ (state << 13);
  const second = first ^ (first >>> 17);

  return (second ^ (second << 5)) >>> 0;
}
