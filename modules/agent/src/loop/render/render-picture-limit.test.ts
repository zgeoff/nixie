import { expect, test } from 'bun:test';
import { renderPictureLimit } from './render-picture-limit.ts';

test.each([
  { limit: { count: 100, bytes: 24 * 1024 * 1024 }, text: '100 pictures and 24 MiB of them' },
  { limit: { count: 1, bytes: 1500 }, text: '1 picture and 1,500 bytes of them' },
])('it renders $text', (row) => {
  expect(renderPictureLimit(row.limit)).toBe(row.text);
});
