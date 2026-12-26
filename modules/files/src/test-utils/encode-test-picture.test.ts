import { expect, test } from 'bun:test';
import { encodeTestPicture } from './encode-test-picture.ts';

test.each(['png', 'jpeg', 'webp'] as const)('it encodes a %s of the size asked', async (format) => {
  const bytes = await encodeTestPicture({ width: 40, height: 30 }, format);

  await expect(new Bun.Image(bytes).metadata()).resolves.toStrictEqual({
    width: 40,
    height: 30,
    format,
  });
});
