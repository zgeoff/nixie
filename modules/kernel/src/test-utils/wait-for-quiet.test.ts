import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { waitForQuiet } from './wait-for-quiet.ts';

test('it returns after a chain of store transactions that was under way has ended', async () => {
  const store = await createTestStore([]);

  const ended: number[] = [];

  const runChain = async () => {
    for (let index = 0; index < 30; index += 1) {
      await store.withWriteTransaction(() => Promise.resolve());

      ended.push(index);
    }
  };

  const chain = runChain();

  await waitForQuiet();

  const count = ended.length;

  await chain;

  expect(count).toBe(30);
});
