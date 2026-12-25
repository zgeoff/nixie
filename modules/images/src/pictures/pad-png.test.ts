import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { padPNG } from './pad-png.ts';
import { readPNGPixels } from './read-png-pixels.ts';

test('it pads a wide picture into a canvas, keeping the picture in the middle and the rest clear', async () => {
  const wide = await encodeTestPicture({ width: 200, height: 50 }, 'png');
  const padded = await padPNG(wide, { width: 100, height: 100 });

  const pixels = readPNGPixels(padded);
  const alphaAt = (x: number, y: number) => pixels.rgba[(y * 100 + x) * 4 + 3];

  expect({
    size: [pixels.width, pixels.height],
    top: alphaAt(50, 5),
    middle: alphaAt(50, 50),
  }).toStrictEqual({ size: [100, 100], top: 0, middle: 255 });
});

test('it keeps the colour of the picture it pads', async () => {
  const square = await encodeTestPicture({ width: 10, height: 10 }, 'png');
  const padded = await padPNG(square, { width: 40, height: 20 });

  const middle = (10 * 40 + 20) * 4;

  expect([...readPNGPixels(padded).rgba.subarray(middle, middle + 4)]).toStrictEqual([
    255, 0, 0, 255,
  ]);
});
