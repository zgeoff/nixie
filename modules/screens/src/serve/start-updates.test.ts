import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startUpdates } from './start-updates.ts';

test('it reads once at a time, and once more for every change that came during a read', async () => {
  const gate = Promise.withResolvers<void>();
  const reads: number[] = [];

  const update = startUpdates(async () => {
    reads.push(reads.length);

    await gate.promise;
  });

  update();
  update();
  update();

  const during = reads.length;

  gate.resolve();

  await waitFor(() => {
    expect(reads).toHaveLength(2);
  });

  expect(during).toBe(1);
});
