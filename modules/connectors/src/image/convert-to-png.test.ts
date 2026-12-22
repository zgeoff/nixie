import { expect, test } from 'bun:test';
import { crc32 } from 'node:zlib';
import invariant from 'tiny-invariant';
import { encodeTestImage } from '../test-utils/encode-test-image';
import { convertToPng } from './convert-to-png';

test('it drops the text that a PNG carries beside its pixels', async () => {
  const png = await encodeTestImage({ width: 40, height: 20 }, 'png');

  const chunk = Buffer.from('tEXtComment\0code 581', 'latin1');
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);

  length.writeUInt32BE(chunk.length - 4);
  checksum.writeUInt32BE(crc32(chunk));

  // a PNG opens with 8 bytes of signature and a 25-byte header chunk
  const labelled = Buffer.concat([png.subarray(0, 33), length, chunk, checksum, png.subarray(33)]);

  const converted = await convertToPng(labelled, { longEdge: null });

  invariant(converted.kind === 'png');

  expect(Buffer.from(converted.bytes).includes('code 581')).toBe(false);
});
