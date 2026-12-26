import { expect, test } from 'bun:test';
import { pickPixelBox } from './pick-pixel-box.ts';

test.each([
  {
    title: 'the whole',
    region: { left: 0, top: 0, width: 1, height: 1 },
    box: { left: 0, top: 0, width: 4, height: 2 },
  },
  {
    title: 'the bottom right',
    region: { left: 0.5, top: 0.5, width: 0.5, height: 0.5 },
    box: { left: 2, top: 1, width: 2, height: 1 },
  },
  {
    title: 'a part between pixels, rounded outward',
    region: { left: 0.3, top: 0, width: 0.3, height: 0.1 },
    box: { left: 1, top: 0, width: 2, height: 1 },
  },
  {
    title: 'a part past the edge',
    region: { left: 0.75, top: 0.5, width: 1, height: 1 },
    box: { left: 3, top: 1, width: 1, height: 1 },
  },
  {
    title: 'the smallest part at the far corner',
    region: { left: 0.9999, top: 0.9999, width: 0.0001, height: 0.0001 },
    box: { left: 3, top: 1, width: 1, height: 1 },
  },
])('#pickPixelBox picks $title', (row) => {
  expect(pickPixelBox(row.region, { width: 4, height: 2 })).toStrictEqual(row.box);
});

test('#pickPixelBox adds no pixel when the shares add up with a rounding error', () => {
  const box = pickPixelBox({ left: 0.1, top: 0, width: 0.2, height: 1 }, { width: 10, height: 1 });

  expect(box).toStrictEqual({ left: 1, top: 0, width: 2, height: 1 });
});

test('#pickPixelBox takes a pixel that the part reaches by a sliver', () => {
  const box = pickPixelBox(
    { left: 0.49999995, top: 0, width: 0.1, height: 1 },
    { width: 10, height: 1 },
  );

  expect(box).toStrictEqual({ left: 4, top: 0, width: 2, height: 1 });
});
