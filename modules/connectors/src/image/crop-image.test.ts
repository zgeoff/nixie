import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { encodeTestImage } from '../test-utils/encode-test-image';
import { cropImage } from './crop-image';
import { encodePng } from './encode-png';
import { readPngPixels } from './read-png-pixels';

test('it shows only the region, enlarged to the long edge', async () => {
  const red = [255, 0, 0, 255];
  const blue = [0, 0, 255, 255];

  const halves = await encodePng({
    width: 4,
    height: 1,
    rgba: Uint8Array.from([red, red, blue, blue].flat()),
  });

  const cropped = await cropImage(halves, { left: 0.5, top: 0, width: 0.5, height: 1 }, 100);

  invariant(cropped.kind === 'image');

  const pixels = readPngPixels(cropped.image.bytes);

  expect([pixels?.width, pixels?.height]).toStrictEqual([100, 50]);
  expect([...(pixels?.rgba.subarray(0, 4) ?? [])]).toStrictEqual(blue);
});

test.each(['jpeg', 'webp'] as const)('it crops a %s', async (format) => {
  const picture = await encodeTestImage({ width: 40, height: 40 }, format);
  const cropped = await cropImage(picture, { left: 0, top: 0, width: 0.5, height: 0.25 }, 80);

  expect(cropped).toStrictEqual({
    kind: 'image',
    image: { mediaType: 'image/png', bytes: expect.any(Uint8Array) },
    width: 80,
    height: 40,
  });
});

test('it returns unreadable for bytes that are no picture', async () => {
  const cropped = await cropImage(
    new TextEncoder().encode('a shopping list'),
    { left: 0, top: 0, width: 1, height: 1 },
    100,
  );

  expect(cropped).toStrictEqual({ kind: 'unreadable', reason: expect.any(String) });
});
