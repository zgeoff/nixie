import { expect, test } from 'bun:test';
import { buildTestGIF } from './build-test-gif.ts';

test('it builds a GIF of 2 by 1 pixels that decodes', async () => {
  const gif = buildTestGIF([
    [0, 1],
    [2, 3],
  ]);

  await expect(new Bun.Image(gif).png().bytes()).resolves.toBeInstanceOf(Uint8Array);
});

test('it builds a GIF that reads as a GIF of 2 by 1 pixels', async () => {
  await expect(new Bun.Image(buildTestGIF([[0, 1]])).metadata()).resolves.toStrictEqual({
    width: 2,
    height: 1,
    format: 'gif',
  });
});

test('it builds a frame for each pair of indices', () => {
  const one = buildTestGIF([[0, 1]]);

  const two = buildTestGIF([
    [0, 1],
    [2, 3],
  ]);

  expect(two.length - one.length).toBe(one.length - buildTestGIF([]).length);
});
