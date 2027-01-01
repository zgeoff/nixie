import { expect, test } from 'bun:test';
import { runForgetAll } from './run-forget-all.ts';
import type { ForgetProgress } from './run-forget-all.ts';

test('it asks again until nothing is left, each time from when the first answer began', async () => {
  const inputs: unknown[] = [];
  const told: ForgetProgress[] = [];

  const forgotten = await runForgetAll(
    (input) => {
      inputs.push(input);

      return Promise.resolve({
        kind: 'forgotten',
        itemIDs: [`item-${String(inputs.length)}`],
        left: {
          inventory: { active: 'c'.repeat(64), retired: 'd'.repeat(64) },
          items: 2 - inputs.length,
          startedAtMs: 5,
        },
      });
    },
    {
      inventory: { active: 'a'.repeat(64), retired: 'b'.repeat(64) },
      onProgress: (progress) => {
        told.push(progress);
      },
      signal: new AbortController().signal,
    },
  );

  expect({ forgotten, inputs, told }).toStrictEqual({
    forgotten: 2,
    inputs: [
      {
        all: true,
        startedAtMs: null,
        expectedInventory: { active: 'a'.repeat(64), retired: 'b'.repeat(64) },
      },
      {
        all: true,
        startedAtMs: 5,
        expectedInventory: { active: 'c'.repeat(64), retired: 'd'.repeat(64) },
      },
    ],
    told: [
      { forgotten: 1, left: 1 },
      { forgotten: 2, left: 0 },
    ],
  });
});

test('it forgets nothing when the signal aborted before the first item', async () => {
  const inputs: unknown[] = [];

  const forgotten = await runForgetAll(
    (input) => {
      inputs.push(input);

      return Promise.resolve({
        kind: 'forgotten',
        itemIDs: ['item-1'],
        left: {
          inventory: { active: 'c'.repeat(64), retired: 'd'.repeat(64) },
          items: 0,
          startedAtMs: 5,
        },
      });
    },
    {
      inventory: { active: 'a'.repeat(64), retired: 'b'.repeat(64) },
      onProgress: () => {},
      signal: AbortSignal.abort(),
    },
  );

  expect({ forgotten, inputs }).toStrictEqual({ forgotten: 0, inputs: [] });
});

test('it leaves the rest once the signal aborts, and returns how many went', async () => {
  const inputs: unknown[] = [];

  const controller = new AbortController();

  const forgotten = await runForgetAll(
    (input) => {
      inputs.push(input);
      controller.abort();

      return Promise.resolve({
        kind: 'forgotten',
        itemIDs: ['item-1'],
        left: {
          inventory: { active: 'c'.repeat(64), retired: 'd'.repeat(64) },
          items: 2 - inputs.length,
          startedAtMs: 5,
        },
      });
    },
    {
      inventory: { active: 'a'.repeat(64), retired: 'b'.repeat(64) },
      onProgress: () => {},
      signal: controller.signal,
    },
  );

  expect({ forgotten, inputs }).toStrictEqual({
    forgotten: 1,
    inputs: [
      {
        all: true,
        startedAtMs: null,
        expectedInventory: { active: 'a'.repeat(64), retired: 'b'.repeat(64) },
      },
    ],
  });
});
