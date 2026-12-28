import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { ActionID } from '../types.ts';
import { createCauseGrants } from './create-cause-grants.ts';

test('#abortAction only interrupts the named action until it ends', () => {
  const grants = createCauseGrants();
  const id = toTagged<ActionID>('action-1');
  const first = grants.startRun(id);

  first.end();

  const named = grants.startRun();

  named.claim(id);

  const other = grants.startRun(toTagged<ActionID>('action-2'));

  grants.abortAction(id);

  expect([first.signal.aborted, named.signal.aborted, other.signal.aborted]).toStrictEqual([
    false,
    true,
    false,
  ]);
});

test('#abortAction still reaches the winning approval when the other attempt ends', () => {
  const grants = createCauseGrants();
  const id = toTagged<ActionID>('action-1');
  const first = grants.startRun(id);
  const second = grants.startRun(id);

  second.end();
  grants.abortAction(id);

  expect([first.signal.aborted, second.signal.aborted]).toStrictEqual([true, false]);
});
