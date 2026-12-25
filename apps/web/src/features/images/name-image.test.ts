import { expect, test } from 'bun:test';
import { nameImage } from './name-image.ts';

test.each([
  [{ name: 'Pond', prompt: 'a heron' }, 'Pond'],
  [{ name: null, prompt: 'a heron' }, 'a heron'],
  [{ name: null, prompt: null }, 'An image with no name'],
])('it calls %o "%s"', (image, expected) => {
  expect(nameImage(image)).toBe(expected);
});
