import { expect, test } from 'bun:test';
import type { ActionID, ActionResult } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { toAnswer } from './to-answer.ts';

test.each<[string, (actionID: ActionID) => ActionResult, string, string]>([
  [
    'a send that failed after a try',
    (actionID) => ({
      kind: 'sent',
      actionID,
      outcome: { kind: 'failed', reason: 'the post is shut', mayHaveGone: true },
    }),
    'failed',
    'the post is shut, and an earlier try may have gone out',
  ],
  [
    'a send that was called off',
    (actionID) => ({ kind: 'sent', actionID, outcome: { kind: 'abandoned', by: 'stop' } }),
    'withdrawn',
    'it was called off before it went out',
  ],
  [
    'a send that nobody can tell of',
    (actionID) => ({ kind: 'sent', actionID, outcome: { kind: 'unknown', attempts: 2 } }),
    'unknown',
    'nobody knows whether it happened. Check before you do it again. A message comes if it settles',
  ],
  [
    'an answer of no with a note',
    (actionID) => ({ kind: 'rejected', actionID, byActorID: 'user', note: 'not today' }),
    'rejected',
    'Robin said no: not today',
  ],
  [
    'an input that does not fit',
    () => ({ kind: 'invalid', issues: [{ path: ['beds', 0], message: 'is no bed' }] }),
    'invalid',
    'beds.0: is no bed',
  ],
  [
    'a question that ran out',
    (actionID) => ({ kind: 'expired', actionID, source: 'policy' }),
    'expired',
    'nobody answered the question about it in time',
  ],
])('it gives the program %s as an error', (_what, build, kind, reason) => {
  const result = build(toTagged<ActionID>('action-1'));

  expect(toAnswer(result, null, 'Robin')).toStrictEqual({
    kind,
    answer: { ok: false, kind, reason },
  });
});
