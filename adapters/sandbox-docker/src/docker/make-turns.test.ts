import { expect, test } from 'bun:test';
import { makeTurns } from './make-turns.ts';

test('it starts a call for an ID once the one before it ends, also in failure, and one for another ID at once', async () => {
  const runInTurn = makeTurns();
  const steps: string[] = [];
  const held = Promise.withResolvers<void>();

  const first = runInTurn('shed', async () => {
    steps.push('shed 1 starts');

    await held.promise;
  });

  const second = runInTurn('shed', () => {
    steps.push('shed 2 starts');

    return Promise.resolve('swept');
  });

  await runInTurn('barn', () => {
    steps.push('barn starts');

    return Promise.resolve();
  });

  steps.push('shed 1 fails');
  held.reject(new Error('the door is stuck'));

  const [failed, swept] = await Promise.allSettled([first, second]);

  expect({ steps, failed: failed.status, swept }).toStrictEqual({
    steps: ['shed 1 starts', 'barn starts', 'shed 1 fails', 'shed 2 starts'],
    failed: 'rejected',
    swept: { status: 'fulfilled', value: 'swept' },
  });
});
