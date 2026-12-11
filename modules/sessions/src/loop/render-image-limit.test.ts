import { expect, test } from 'bun:test';
import { renderImageLimit } from './render-image-limit';

test.each([
  [{ count: 100, bytes: 24 * 1024 * 1024 }, '100 images and 24 MiB of them'],
  [{ count: 1, bytes: 1_000_000 }, '1 image and 1,000,000 bytes of them'],
  [{ count: 20, bytes: 512 }, '20 images and 512 bytes of them'],
])('it renders the limit %o as %p', (limit, rendered) => {
  expect(renderImageLimit(limit)).toBe(rendered);
});
