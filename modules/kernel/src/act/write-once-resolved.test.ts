import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { ResumeResult } from '../kernel-parts.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import type { ActionID } from '../types.ts';
import { UnresolvedCommitError } from './unresolved-commit-error.ts';
import { writeOnceResolved } from './write-once-resolved.ts';

test('it stops retrying an unresolved claimed approval when the action is forgotten', async () => {
  const forgotten = new AbortController();
  const host = new AbortController();

  const waiting = Promise.withResolvers<void>();
  const clock = manualClock(0);
  const actionID = toTagged<ActionID>('approval-action');

  const erased: ResumeResult = {
    kind: 'failed',
    actionID,
    reason: 'the record of this action was forgotten',
  };

  const attempts: boolean[] = [];

  const committing = writeOnceResolved(
    { signal: host.signal, clock },
    { actionID, runSignal: forgotten.signal, isClaimed: true, onWaiting: waiting.resolve },
    () => {
      attempts.push(forgotten.signal.aborted);

      return attempts.length === 1
        ? Promise.reject(new UnresolvedCommitError())
        : Promise.resolve(erased);
    },
  );

  await waiting.promise;

  forgotten.abort();

  expect({ result: await committing, attempts }).toStrictEqual({
    result: erased,
    attempts: [false],
  });
});
