import { expect, test } from 'bun:test';
import { nameImage } from './name-image.ts';

test.each([
  [{ name: 'Pond', shortID: 'img_4d2s' }, 'Pond'],
  [{ name: null, shortID: 'img_4d2s' }, 'img_4d2s'],
])('it calls %o "%s"', (image, expected) => {
  expect(nameImage(image)).toBe(expected);
});
