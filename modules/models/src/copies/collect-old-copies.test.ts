import { expect, test } from 'bun:test';
import { collectOldCopies } from './collect-old-copies.ts';

test('it drops the oldest copies past the bytes, and keeps the newest that fit', () => {
  const copies = [
    { request_id: 'first', bytes: 40, kept_at_ms: 1 },
    { request_id: 'third', bytes: 40, kept_at_ms: 3 },
    { request_id: 'second', bytes: 40, kept_at_ms: 2 },
  ];

  expect(collectOldCopies(copies, { days: 7, bytes: 80 }, 10)).toStrictEqual(['first']);
});

test('it drops a copy once it is as old as the days', () => {
  const copies = [
    { request_id: 'old', bytes: 1, kept_at_ms: 0 },
    { request_id: 'new', bytes: 1, kept_at_ms: 1 },
  ];

  const nowMs = 7 * 24 * 60 * 60_000;

  expect(collectOldCopies(copies, { days: 7, bytes: 80 }, nowMs)).toStrictEqual(['old']);
});
