import { expect, test } from 'bun:test';
import { buildPNGHeader } from '../test-utils/build-png-header.ts';
import { encodeTestPicture } from '../test-utils/encode-test-picture.ts';
import { probeIsPicture } from './probe-is-picture.ts';

test('#probeIsPicture takes a picture of its type', async () => {
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  await expect(probeIsPicture('image/png', picture)).resolves.toBeTrue();
});

test('#probeIsPicture takes a picture too large to show, from its header', async () => {
  const header = buildPNGHeader({ width: 40_000, height: 30_000 });

  await expect(probeIsPicture('image/png', header)).resolves.toBeTrue();
});

test('#probeIsPicture refuses text behind the first bytes of a picture', async () => {
  const bytes = Buffer.concat([
    Uint8Array.fromHex('89504e470d0a1a0a'),
    Buffer.from('user:gardener:trowel-pass-1, and a note that is long enough to pass for a header'),
  ]);

  await expect(probeIsPicture('image/png', bytes)).resolves.toBeFalse();
});

test('#probeIsPicture refuses a picture of another type', async () => {
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  await expect(probeIsPicture('text/csv', picture)).resolves.toBeFalse();
});

test('#probeIsPicture refuses text behind the header of a picture', async () => {
  const bytes = Buffer.concat([
    buildPNGHeader({ width: 100, height: 100 }),
    Buffer.from('user:gardener:trowel-pass-1'),
  ]);

  await expect(probeIsPicture('image/png', bytes)).resolves.toBeFalse();
});

test('#probeIsPicture takes a JPEG that is cut off halfway, which nixie still shows', async () => {
  const jpeg = await encodeTestPicture({ width: 400, height: 300 }, 'jpeg');

  await expect(probeIsPicture('image/jpeg', jpeg.subarray(0, jpeg.length / 2))).resolves.toBeTrue();
});
