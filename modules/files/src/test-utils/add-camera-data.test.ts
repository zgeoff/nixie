import { expect, test } from 'bun:test';
import { addCameraData } from './add-camera-data.ts';
import { encodeTestPicture } from './encode-test-picture.ts';

test('it pads a JPEG to at least the bytes asked, in whole segments', async () => {
  const jpeg = await encodeTestPicture({ width: 30, height: 20 }, 'jpeg');

  expect(addCameraData(jpeg, 1_000_000).length).toBeWithin(1_000_000, 1_000_000 + 65_537);
});

test('it pads a JPEG that still reads as the same picture', async () => {
  const jpeg = await encodeTestPicture({ width: 30, height: 20 }, 'jpeg');

  const padded = addCameraData(jpeg, 200_000);

  const pixels = await new Bun.Image(jpeg).png().bytes();

  await expect(new Bun.Image(padded).png().bytes()).resolves.toStrictEqual(pixels);
});
