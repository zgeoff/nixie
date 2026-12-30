import { expect, test } from 'bun:test';
import { pickPictureLimit } from './pick-picture-limit.ts';

test.each([
  {
    title: 'a model that names none',
    model: undefined,
    limit: { count: 100, bytes: 24 * 1024 * 1024 },
  },
  {
    title: 'a model that names its own limit',
    model: { count: 20, bytes: 500 },
    limit: { count: 20, bytes: 500 },
  },
  {
    title: 'a model that sees none',
    model: null,
    limit: null,
  },
])('it picks the limit for $title', (row) => {
  expect(pickPictureLimit(row.model)).toStrictEqual(row.limit);
});
