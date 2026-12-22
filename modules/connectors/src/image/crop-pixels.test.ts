import { expect, test } from 'bun:test';
import { cropPixels } from './crop-pixels';

test.each([
  {
    part: 'the whole',
    region: { left: 0, top: 0, width: 1, height: 1 },
    size: { width: 4, height: 2 },
    reds: [0, 1, 2, 3, 4, 5, 6, 7],
  },
  {
    part: 'the top left',
    region: { left: 0, top: 0, width: 0.5, height: 0.5 },
    size: { width: 2, height: 1 },
    reds: [0, 1],
  },
  {
    part: 'the bottom right',
    region: { left: 0.5, top: 0.5, width: 0.5, height: 0.5 },
    size: { width: 2, height: 1 },
    reds: [6, 7],
  },
  {
    part: 'a part between pixels',
    region: { left: 0.3, top: 0, width: 0.3, height: 0.1 },
    size: { width: 2, height: 1 },
    reds: [1, 2],
  },
  {
    part: 'a part past the edge',
    region: { left: 0.75, top: 0.5, width: 1, height: 1 },
    size: { width: 1, height: 1 },
    reds: [7],
  },
  {
    part: 'the smallest part at the far corner',
    region: { left: 0.9999, top: 0.9999, width: 0.0001, height: 0.0001 },
    size: { width: 1, height: 1 },
    reds: [7],
  },
])('it cuts out $part', (row) => {
  // 4 by 2 pixels, whose red is the pixel's number in reading order
  const rgba = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap((red) => [red, 0, 0, 255]));
  const part = cropPixels({ width: 4, height: 2, rgba }, row.region);

  expect(part).toStrictEqual({
    ...row.size,
    rgba: Uint8Array.from(row.reds.flatMap((red) => [red, 0, 0, 255])),
  });
});

test('it adds no pixel when the shares add up with a rounding error', () => {
  const rgba = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((red) => [red, 0, 0, 255]));

  const part = cropPixels(
    { width: 10, height: 1, rgba },
    { left: 0.1, top: 0, width: 0.2, height: 1 },
  );

  expect(part).toStrictEqual({
    width: 2,
    height: 1,
    rgba: Uint8Array.of(1, 0, 0, 255, 2, 0, 0, 255),
  });
});
