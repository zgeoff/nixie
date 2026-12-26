import { expect, test } from 'bun:test';
import { buildFoundPage } from './build-found-page.ts';

test('it puts the control in the top page of that origin', () => {
  expect(buildFoundPage('https://shop.test', 'E4')).toStrictEqual({
    origin: 'https://shop.test',
    controls: [{ control: 'E4', origin: 'https://shop.test', depth: 0 }],
    left: expect.any(Promise),
    secretGone: expect.any(Promise),
  });
});
