import { expect, test } from 'bun:test';
import { pickPictureCut } from './pick-picture-cut.ts';

function setupTest() {
  return {
    record: (eventID: string, count: number, bytes: number) => ({
      eventID,
      tally: { count, bytes },
    }),
  };
}

test('it cuts nothing for exactly the count and exactly the bytes', () => {
  const ctx = setupTest();
  const records = [ctx.record('a', 2, 800), ctx.record('b', 2, 800)];

  expect(pickPictureCut(records, { count: 4, bytes: 1600 })).toBeNull();
});

test('it cuts the oldest records once the count passes, down to half of it', () => {
  const ctx = setupTest();
  const records = ['a', 'b', 'c', 'd', 'e'].map((id) => ctx.record(id, 1, 10));

  expect(pickPictureCut(records, { count: 4, bytes: 10_000 })).toStrictEqual({
    kept: [ctx.record('d', 1, 10), ctx.record('e', 1, 10)],
    leftOut: 3,
    oversizedID: null,
  });
});

test('it cuts the oldest records once the bytes pass, down to half of them', () => {
  const ctx = setupTest();
  const records = [ctx.record('a', 1, 600), ctx.record('b', 1, 350), ctx.record('c', 1, 200)];

  expect(pickPictureCut(records, { count: 100, bytes: 1000 })).toStrictEqual({
    kept: [ctx.record('c', 1, 200)],
    leftOut: 2,
    oversizedID: null,
  });
});

test('it keeps the record with the newest picture whole when that record alone passes half the limit', () => {
  const ctx = setupTest();
  const records = [ctx.record('a', 2, 20), ctx.record('b', 3, 30)];

  expect(pickPictureCut(records, { count: 4, bytes: 10_000 })).toStrictEqual({
    kept: [ctx.record('b', 3, 30)],
    leftOut: 2,
    oversizedID: null,
  });
});

test('it leaves out the newest record when its pictures alone pass the limit, with every one before it', () => {
  const ctx = setupTest();
  const records = [ctx.record('a', 1, 10), ctx.record('b', 3, 30)];

  expect(pickPictureCut(records, { count: 2, bytes: 10_000 })).toStrictEqual({
    kept: [],
    leftOut: 4,
    oversizedID: 'b',
  });
});

test('it keeps the record after one whose pictures alone pass the limit whole', () => {
  const ctx = setupTest();
  const records = [ctx.record('a', 3, 30), ctx.record('b', 1, 10)];

  expect(pickPictureCut(records, { count: 2, bytes: 10_000 })).toStrictEqual({
    kept: [ctx.record('b', 1, 10)],
    leftOut: 3,
    oversizedID: 'a',
  });
});
