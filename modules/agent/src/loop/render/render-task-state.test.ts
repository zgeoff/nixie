import { expect, test } from 'bun:test';
import type { ActionID, ActionResult, QuestionID } from '@heynixie/kernel';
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
    cut: {
      kind: 'failed',
      actionID,
      reason:
        'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
    } satisfies ActionResult,
    failed: { kind: 'failed', actionID, reason: 'no such bed' } satisfies ActionResult,
  };
}

test("it renders each proposal and action in v1's words", () => {
  const ctx = setupTest();

  const text = renderTaskState(
    [
      { operation: 'mail.send', result: ctx.asked, shortID: 'k7f2' },
      { operation: 'mail.send', result: ctx.rejected, shortID: 'a1b2' },
      { operation: 'mail.send', result: ctx.expired, shortID: 'c3d4' },
      { operation: 'mail.send', result: ctx.done, shortID: 'p4t8' },
      { operation: 'mail.archive', result: ctx.unknown, shortID: 'w2n6' },
      { operation: 'garden.dig', result: ctx.cut, shortID: null },
      { operation: 'garden.dig', result: ctx.failed, shortID: null },
    ],
    'Rowan',
  );

  expect(text?.split('\n')).toStrictEqual([
    'This is where the task stands in nixie’s records, which a summary may have lost.',
    'Proposals:',
    '- proposal k7f2 (action): still waiting for Rowan’s answer, so do not act as if it were approved',
    '- proposal a1b2 (action): declined by Rowan, so do not act on it',
    '- proposal c3d4 (action): lapsed with no answer, so do not act on it',
    'Actions:',
    '- action p4t8 (mail.send): done',
    '- action w2n6 (mail.archive): unknown: it may or may not have happened, so do not report it as done and do not repeat it',
    '- action (garden.dig): unknown: it may or may not have happened, so do not report it as done and do not repeat it',
    '- action (garden.dig): failed',
  ]);
});

test('it renders nothing for a turn that never acted', () => {
  expect(renderTaskState([], 'Rowan')).toBeNull();
});
