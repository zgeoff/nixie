import { expect, test } from 'bun:test';
import { encodePng } from './encode-png';
import { readPngPixels } from './read-png-pixels';

test('it encodes pixels as a PNG that reads back as the same pixels', async () => {
  const pixels = {
    width: 2,
    height: 2,
    rgba: Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 8, 7, 128),
  };

  const png = await encodePng(pixels);

  expect(readPngPixels(png)).toStrictEqual(pixels);
});
