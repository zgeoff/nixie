import { expect, test } from 'bun:test';
import { pickPictureBatch } from './pick-picture-batch.ts';

function setupTest() {
  return {
    limit: { count: 2, bytes: 1000 },
    none: { count: 0, bytes: 0 },
    tally: (count: number) => ({ count, bytes: count * 10 }),
  };
}

test('it takes unread messages up to the picture limit, and leaves the rest', () => {
  const ctx = setupTest();
  const tallies = [ctx.tally(1), ctx.tally(1), ctx.tally(1), ctx.tally(0)];

  expect(pickPictureBatch(tallies, { limit: ctx.limit, held: ctx.none, minimum: 1 })).toStrictEqual(
    { count: 2, isFull: true },
  );
});

test('it takes a message with no picture beside a turn that holds the limit', () => {
  const ctx = setupTest();

  expect(
    pickPictureBatch([ctx.tally(0)], { limit: ctx.limit, held: ctx.limit, minimum: 0 }),
  ).toStrictEqual({ count: 1, isFull: false });
});

test('it takes a first message that alone passes the limit, and nothing after it', () => {
  const ctx = setupTest();
  const tallies = [ctx.tally(3), ctx.tally(0)];

  expect(pickPictureBatch(tallies, { limit: ctx.limit, held: ctx.none, minimum: 1 })).toStrictEqual(
    { count: 1, isFull: true },
  );
});

test("it leaves a message that doesn't fit beside the turn's pictures", () => {
  const ctx = setupTest();

  expect(
    pickPictureBatch([ctx.tally(1)], { limit: ctx.limit, held: ctx.limit, minimum: 0 }),
  ).toStrictEqual({ count: 0, isFull: true });
});

test('it takes as many messages as the turn must, past one that has no room', () => {
  const ctx = setupTest();
  const tallies = [ctx.tally(1), ctx.tally(3), ctx.tally(2), ctx.tally(1)];

  expect(pickPictureBatch(tallies, { limit: ctx.limit, held: ctx.none, minimum: 3 })).toStrictEqual(
    { count: 3, isFull: true },
  );
});
