import { expect, test } from 'bun:test';
import { crc32 } from 'node:zlib';
import { addEXIFSegment, buildPNGHeader, encodeTestPicture } from '@heynixie/files/test-utils';
import invariant from 'tiny-invariant';
import { convertToPNG } from './convert-to-png.ts';

test('it drops the text that a PNG carries beside its pixels', async () => {
  const png = await encodeTestPicture({ width: 40, height: 20 }, 'png');

  const chunk = Buffer.from('tEXtComment\0code 581', 'latin1');
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);

  length.writeUInt32BE(chunk.length - 4);
  checksum.writeUInt32BE(crc32(chunk));

  // a PNG opens with 8 bytes of signature and a 25-byte header chunk
  const labelled = Buffer.concat([png.subarray(0, 33), length, chunk, checksum, png.subarray(33)]);

  const converted = await convertToPNG(labelled, { longEdge: Infinity });

  invariant(converted.kind === 'png', converted.kind);

  expect(Buffer.from(converted.bytes).includes('code 581')).toBe(false);
});

test('it turns a photo upright, and drops what the camera wrote beside it', async () => {
  const jpeg = await encodeTestPicture({ width: 40, height: 20 }, 'jpeg');

  const photo = addEXIFSegment(jpeg, { orientation: 6, note: 'taken at the pond' });

  const converted = await convertToPNG(photo, { longEdge: 2048 });

  invariant(converted.kind === 'png', converted.kind);

  expect({
    size: converted.size,
    hasNote: Buffer.from(converted.bytes).includes('pond'),
  }).toStrictEqual({ size: { width: 20, height: 40 }, hasNote: false });
});

test('it never enlarges a picture', async () => {
  const webp = await encodeTestPicture({ width: 40, height: 20 }, 'webp');
  const converted = await convertToPNG(webp, { longEdge: 2048 });

  expect(converted).toMatchObject({ kind: 'png', size: { width: 40, height: 20 } });
});

test('it refuses bytes that are no picture', async () => {
  const converted = await convertToPNG(new Uint8Array([1, 2, 3]), { longEdge: 2048 });

  expect(converted).toStrictEqual({
    kind: 'unreadable',
    reason: 'it does not decode as a picture',
  });
});

test('it refuses a picture whose header names over 25 million pixels', async () => {
  const converted = await convertToPNG(buildPNGHeader({ width: 5001, height: 5000 }), {
    longEdge: 2048,
  });

  expect(converted.kind).toBe('unreadable');
});
