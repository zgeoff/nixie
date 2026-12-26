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
        left: { items: 2 - inputs.length, startedAtMs: 5 },
      });
    },
    (progress) => {
      told.push(progress);
    },
  );

  expect({ forgotten, inputs, told }).toStrictEqual({
    forgotten: 2,
    inputs: [{ all: true }, { all: true, startedAtMs: 5 }],
    told: [
      { forgotten: 1, left: 1 },
      { forgotten: 2, left: 0 },
    ],
  });
});
