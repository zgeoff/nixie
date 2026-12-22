import { expect, test } from 'bun:test';
import { addEXIFSegment } from './add-exif-segment.ts';
import { encodeTestPicture } from './encode-test-picture.ts';

test('it adds an orientation that a reader of the JPEG follows', async () => {
  const jpeg = await encodeTestPicture({ width: 30, height: 20 }, 'jpeg');

  const turned = addEXIFSegment(jpeg, { orientation: 6, note: 'lat 51.5' });

  await expect(new Bun.Image(turned).metadata()).resolves.toStrictEqual({
    width: 20,
    height: 30,
    format: 'jpeg',
  });
});

test('it adds the note to the bytes of the JPEG', async () => {
  const jpeg = await encodeTestPicture({ width: 30, height: 20 }, 'jpeg');

  const tagged = addEXIFSegment(jpeg, { orientation: 1, note: 'lat 51.5' });

  expect(Buffer.from(tagged).includes('lat 51.5')).toBeTrue();
});
