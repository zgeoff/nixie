import { expect, test } from 'bun:test';
import { pickPictureLimit } from './pick-picture-limit.ts';

test.each([
  {
    title: 'a model that names none',
    model: undefined,
    thread: null,
    limit: { count: 100, bytes: 24 * 1024 * 1024 },
  },
  {
    title: 'a thread that takes fewer',
    model: { count: 20, bytes: 500 },
    thread: { count: 4, bytes: 900 },
    limit: { count: 4, bytes: 500 },
  },
  {
    title: 'a model that sees none',
    model: null,
    thread: { count: 4, bytes: 900 },
    limit: null,
  },
])('it picks the limit for $title', (row) => {
  expect(pickPictureLimit(row.model, row.thread)).toStrictEqual(row.limit);
});
