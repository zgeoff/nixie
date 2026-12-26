import { expect, test } from 'bun:test';
import { readRejection } from './read-rejection.ts';

test('#readRejection returns the reason of a promise that rejects', async () => {
  const reason = await readRejection(Promise.reject(new Error('refused')));

  expect(reason).toStrictEqual(new Error('refused'));
});

test('#readRejection throws for a promise that resolves', async () => {
  const outcome = await readRejection(readRejection(Promise.resolve('fine')));

  expect(outcome).toStrictEqual(
    new Error('the promise resolved, and the test expected it to reject'),
  );
});
