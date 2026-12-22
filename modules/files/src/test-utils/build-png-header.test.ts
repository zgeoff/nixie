import { expect, test } from 'bun:test';
import { buildPNGHeader } from './build-png-header.ts';

test('it builds a PNG header that claims the size asked', async () => {
  const header = buildPNGHeader({ width: 10_000, height: 8000 });

  await expect(new Bun.Image(header).metadata()).resolves.toStrictEqual({
    width: 10_000,
    height: 8000,
    format: 'png',
  });
});
