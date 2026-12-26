import { expect, test } from 'bun:test';
import { listSteps } from './list-steps.ts';

test('it runs a step only after the reader took the row before it', async () => {
  const seen: unknown[] = [];

  const steps = listSteps<readonly [number]>([
    [1],
    () => {
      seen.push('step');
    },
    [2],
  ]);

  for await (const row of steps) {
    seen.push(row);
  }

  expect(seen).toStrictEqual([[1], 'step', [2]]);
});
