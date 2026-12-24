import { expect, test } from 'bun:test';
import type { ActionID, ActionResult } from '@heynixie/kernel';
import type { QuestionID } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import { renderTaskState } from './render-task-state.ts';

function setupTest() {
  const actionID = toTagged<ActionID>('action-1');

  return {
    asked: {
      kind: 'asked',
      actionID,
      questionID: toTagged<QuestionID>('question-1'),
      shortID: 'k7f2',
    } satisfies ActionResult,
    rejected: { kind: 'rejected', actionID, byActorID: 'owner' } satisfies ActionResult,
    expired: { kind: 'expired', actionID, source: 'policy' } satisfies ActionResult,
    done: { kind: 'done', actionID, value: null } satisfies ActionResult,
    unknown: {
      kind: 'sent',
      actionID,
      outcome: { kind: 'unknown', attempts: 1 },
    } satisfies ActionResult,
    lost: {
      kind: 'sent',
      actionID,
      outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true },
    } satisfies ActionResult,
    cut: {
      kind: 'failed',
      actionID,
      reason:
        'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
    } satisfies ActionResult,
    failed: { kind: 'failed', actionID, reason: 'no such bed' } satisfies ActionResult,
    forgotten: {
      kind: 'failed',
      actionID,
      reason: 'the record of this action was forgotten',
    } satisfies ActionResult,
  };
}

test('it renders each proposal and action in a line of its own, and claims no approval for a forgotten one', () => {
  const ctx = setupTest();

  const text = renderTaskState(
    [
      { operation: 'mail.send', result: ctx.asked, shortID: 'act_k7f2', questionShortID: 'k7f2' },
      {
        operation: 'mail.send',
        result: ctx.rejected,
        shortID: 'act_a1b2',
        questionShortID: 'a1b2',
      },
      { operation: 'mail.send', result: ctx.expired, shortID: 'act_c3d4', questionShortID: 'c3d4' },
      { operation: 'mail.send', result: ctx.done, shortID: 'p4t8', questionShortID: 'm3q9' },
      { operation: 'mail.archive', result: ctx.unknown, shortID: 'w2n6', questionShortID: null },
      { operation: 'mail.archive', result: ctx.lost, shortID: 'w2n7', questionShortID: null },
      { operation: 'garden.dig', result: ctx.cut, shortID: null, questionShortID: null },
      { operation: 'garden.dig', result: ctx.failed, shortID: null, questionShortID: null },
      { operation: 'garden.dig', result: ctx.forgotten, shortID: null, questionShortID: 'h5j7' },
    ],
    'Rowan',
  );

  expect(text?.split('\n')).toStrictEqual([
    'This is where the task stands in nixie’s records, which a summary may have lost.',
    'Proposals:',
    '- proposal k7f2 (action): still waiting for Rowan’s answer, so do not act as if it were approved',
    '- proposal a1b2 (action): declined by Rowan, so do not act on it',
    '- proposal c3d4 (action): lapsed with no answer, so do not act on it',
    '- proposal m3q9 (action): approved by Rowan',
    'Actions:',
    '- action p4t8 (mail.send): done',
    '- action w2n6 (mail.archive): unknown: it may or may not have happened, so do not report it as done and do not repeat it',
    '- action w2n7 (mail.archive): unknown: it may or may not have happened, so do not report it as done and do not repeat it',
    '- action (garden.dig): unknown: it may or may not have happened, so do not report it as done and do not repeat it',
    '- action (garden.dig): failed',
    '- action (garden.dig): failed',
  ]);
});

test('it renders nothing for a turn that never acted', () => {
  expect(renderTaskState([], 'Rowan')).toBeNull();
});

test.each([
  { result: { kind: 'stopped', hasBegun: false } },
  {
    result: {
      kind: 'failed',
      actionID: toTagged<ActionID>('action-1'),
      reason:
        'the result of this action expired: it is old enough that it was removed, which is no error',
    },
  },
  {
    result: {
      kind: 'failed',
      actionID: toTagged<ActionID>('action-1'),
      reason: 'the record of this action is missing',
    },
  },
  {
    result: {
      kind: 'failed',
      actionID: toTagged<ActionID>('action-1'),
      reason: 'the record of this action is damaged',
    },
  },
] satisfies readonly { result: ActionResult }[])(
  'it claims no approval when $result.kind leaves the answer unknown',
  (row) => {
    const text = renderTaskState(
      [
        {
          operation: 'garden.dig',
          result: row.result,
          shortID: 'act_h5j7',
          questionShortID: 'h5j7',
        },
      ],
      'Rowan',
    );

    expect(text ?? '').not.toContain('approved');
  },
);
