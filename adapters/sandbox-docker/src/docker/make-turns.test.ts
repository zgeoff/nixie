import { expect, test } from 'bun:test';
import { makeTurns } from './make-turns.ts';

test('it starts a call for an ID once the one before it ends, also in failure, and one for another ID at once', async () => {
  const turns = makeTurns();
  const steps: string[] = [];
  const held = Promise.withResolvers<void>();

  const first = turns.runInTurn('shed', async () => {
    steps.push('shed 1 starts');

    await held.promise;
  });

  const second = turns.runInTurn('shed', () => {
    steps.push('shed 2 starts');

    return Promise.resolve('swept');
  });

  await turns.runInTurn('barn', () => {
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

test('it ends the call that runs and those that wait when one cuts in, and runs the next after it', async () => {
  const turns = makeTurns();
  const steps: string[] = [];

  const hung = turns.runInTurn('shed', async (signal) => {
    steps.push('the first starts');

    const ended = Promise.withResolvers<never>();

    signal.addEventListener('abort', () => {
      ended.reject(signal.reason);
    });

    await ended.promise;
  });

  const waiting = turns.runInTurn('shed', () => {
    steps.push('the second starts');

    return Promise.resolve();
  });

  const settled = Promise.allSettled([hung, waiting]);

  // The first starts a moment after its turn comes.
  await Promise.resolve();

  await turns.cutIn('shed', () => {
    steps.push('the cut runs');

    return Promise.resolve();
  });

  await turns.runInTurn('shed', () => {
    steps.push('the next runs');

    return Promise.resolve();
  });

  const outcomes = await settled;

  expect({ steps, outcomes: outcomes.map((outcome) => outcome.status) }).toStrictEqual({
    steps: ['the first starts', 'the cut runs', 'the next runs'],
    outcomes: ['rejected', 'rejected'],
  });
});
