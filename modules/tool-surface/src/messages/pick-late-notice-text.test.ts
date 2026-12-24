import { expect, test } from 'bun:test';
import type { ActionResult } from '@heynixie/kernel';
import { buildLateResult } from '../test-utils/build-late-result.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';
import type { LateSettled } from './pick-late-notice-text.ts';

function setupTest() {
  return {
    pickText: (result: ActionResult, facts: Pick<LateSettled, 'question' | 'later'> = {}) =>
      pickLateNoticeText(
        { operation: 'garden.prune', toolName: 'garden_prune', result, ...facts },
        (atMs) => `the time ${String(atMs)}`,
      ),
  };
}

test.each([
  [
    'sending',
    'Your call to garden.prune that waited for the owner was approved. It is still being sent. You hear how it went when it ends.',
  ],
  [
    'invalid',
    'Your call to garden.prune that waited for the owner was approved, but its input was refused when it ran.',
  ],
  [
    'withdrawn',
    'Your call to garden.prune that waited for the owner no longer waits: it was withdrawn before the owner decided, so it did not run.',
  ],
] as const)('it keeps one sentence of its own for a held call that is %s', (kind, expected) => {
  const ctx = setupTest();

  expect(ctx.pickText(buildLateResult(kind))).toStrictEqual({
    kind: 'text',
    text: expected,
    type: 'outcome',
  });
});

test('it says why a held call was withdrawn when a forget erased its record since', () => {
  const ctx = setupTest();

  const picked = ctx.pickText(buildLateResult('failed'), {
    question: {
      shortID: 'qst_1',
      withdrawnBy: { kind: 'changed', subject: { type: 'garden.bed', id: 'b-1' } },
    },
  });

  expect(picked).toStrictEqual({
    kind: 'text',
    text: 'Your call to garden.prune that waited for the owner no longer waits: what it acts on changed first, so it did not run. Look at it again, and call afresh if you still want to.',
    type: 'outcome',
  });
});

test.each([
  [
    'changed',
    { kind: 'changed', subject: { type: 'garden.bed', id: 'b-1' } },
    'Your call to garden.prune that waited for the owner no longer waits: what it acts on changed first, so it did not run. Look at it again, and call afresh if you still want to.',
  ],
  [
    'was forgotten',
    { kind: 'forget', subject: { type: 'garden.bed', id: 'b-1' } },
    'Your call to garden.prune that waited for the owner no longer waits: something it was about was forgotten first, so it did not run.',
  ],
] as const)(
  'it says why a held call was withdrawn when what it is about %s',
  (_how, by, expected) => {
    const ctx = setupTest();

    expect(ctx.pickText({ ...buildLateResult('withdrawn'), by })).toStrictEqual({
      kind: 'text',
      text: expected,
      type: 'outcome',
    });
  },
);

test.each([
  ['with no note', {}, 'Declined `q7`.'],
  [
    'with the note word for word',
    { note: 'Prune it in autumn instead.' },
    'Declined `q7`. Prune it in autumn instead.',
  ],
] as const)('it says that the owner declined the question, %s', (_title, note, expected) => {
  const ctx = setupTest();
  const rejected = { ...buildLateResult('rejected'), ...note };

  expect(ctx.pickText(rejected, { question: { shortID: 'q7' } })).toStrictEqual({
    kind: 'text',
    text: expected,
    type: 'approval',
  });
});

test('it says that the time a call was for passed before the owner answered', () => {
  const ctx = setupTest();
  const expired = { ...buildLateResult('expired'), source: 'operation' } as const;

  expect(ctx.pickText(expired, { question: { shortID: 'q7' } })).toStrictEqual({
    kind: 'text',
    text: 'Your action q7 (garden_prune) lapsed. The time it was for passed before the owner answered, so it did not run.',
    type: 'approval',
  });
});

test('it says that a question the owner never answered lapsed, and names the call', () => {
  const ctx = setupTest();

  expect(ctx.pickText(buildLateResult('expired'), { question: { shortID: 'q7' } })).toStrictEqual({
    kind: 'text',
    text: 'Your action q7 (garden_prune) lapsed.',
    type: 'approval',
  });
});

test.each([
  [
    'put off',
    { shortID: 'q7', untilMs: 5000, isBack: false },
    'Deferred `q7` until the time 5000. It is not answered yet.',
  ],
  [
    'put off with a note',
    { shortID: 'q7', untilMs: 5000, isBack: false, note: 'After the frost.' },
    'Deferred `q7` until the time 5000. It is not answered yet. After the frost.',
  ],
  [
    'back',
    { shortID: 'q7', untilMs: 5000, isBack: true },
    'The deferred proposal `q7` is waiting for an answer again.',
  ],
] as const)('it words a question the owner %s in v1 words', (_title, later, expected) => {
  const ctx = setupTest();

  expect(ctx.pickText(buildLateResult('asked'), { later })).toStrictEqual({
    kind: 'text',
    text: expected,
    type: 'approval',
  });
});

test.each([
  ['done', buildLateResult('done'), { status: 'done', showsResult: true }],
  [
    'a send that went through',
    { ...buildLateResult('sent'), outcome: { kind: 'done', sent: null, confirmedBy: null } },
    { status: 'done', showsResult: true },
  ],
  [
    'a send whose end is unknown',
    { ...buildLateResult('sent'), outcome: { kind: 'unknown', attempts: 1 } },
    { status: 'unknown', showsResult: true },
  ],
  [
    'a send that failed',
    buildLateResult('sent'),
    {
      status: 'failed',
      failure: { sentence: 'it did not run to completion' },
      detail: 'frost',
      showsResult: false,
    },
  ],
  [
    'a send the owner dropped',
    { ...buildLateResult('sent'), outcome: { kind: 'abandoned', by: 'owner' } },
    {
      status: 'failed',
      failure: { sentence: 'the user dropped it', reason: 'dropped' },
      showsResult: false,
    },
  ],
  [
    'a send that a rule stopped',
    { ...buildLateResult('sent'), outcome: { kind: 'abandoned', by: 'ruling' } },
    {
      status: 'failed',
      failure: { sentence: 'a rule denied it', reason: 'rule_denied' },
      showsResult: false,
    },
  ],
  [
    'a send given up for a stop',
    { ...buildLateResult('sent'), outcome: { kind: 'abandoned', by: 'stop' } },
    {
      status: 'failed',
      failure: { sentence: 'it did not run to completion' },
      showsResult: true,
    },
  ],
  [
    'a send that got no answer and may have gone',
    {
      ...buildLateResult('sent'),
      outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true },
    },
    {
      status: 'unknown',
      failure: { sentence: 'it did not run to completion' },
      detail: 'it got no answer',
      showsResult: false,
      mayHaveGone: true,
    },
  ],
  [
    'a send whose time had passed',
    {
      ...buildLateResult('sent'),
      outcome: { kind: 'failed', reason: 'the time to send it had passed', tooLate: true },
    },
    {
      status: 'failed',
      failure: {
        sentence: 'the time to send it had passed, so it was not sent',
        reason: 'too_late',
      },
      showsResult: false,
    },
  ],
  [
    'a send the owner dropped after it may have gone',
    {
      ...buildLateResult('sent'),
      outcome: { kind: 'abandoned', by: 'owner', mayHaveGone: true },
    },
    {
      status: 'unknown',
      failure: { sentence: 'the user dropped it', reason: 'dropped' },
      showsResult: false,
      mayHaveGone: true,
    },
  ],
  [
    'a send that a rule stopped after it may have gone',
    {
      ...buildLateResult('sent'),
      outcome: { kind: 'abandoned', by: 'ruling', mayHaveGone: true },
    },
    {
      status: 'unknown',
      failure: { sentence: 'a rule denied it', reason: 'rule_denied' },
      showsResult: false,
      mayHaveGone: true,
    },
  ],
  [
    'a send given up for a stop after it may have gone',
    {
      ...buildLateResult('sent'),
      outcome: { kind: 'abandoned', by: 'stop', mayHaveGone: true },
    },
    {
      status: 'unknown',
      failure: { sentence: 'it did not run to completion' },
      showsResult: false,
      mayHaveGone: true,
    },
  ],
  [
    'refused',
    buildLateResult('refused'),
    {
      status: 'failed',
      failure: { sentence: 'the call was refused', reason: 'refused' },
      showsResult: true,
    },
  ],
  [
    'denied',
    buildLateResult('denied'),
    {
      status: 'failed',
      failure: { sentence: 'a rule denied it', reason: 'rule_denied' },
      showsResult: false,
    },
  ],
  [
    'failed',
    buildLateResult('failed'),
    {
      status: 'failed',
      failure: { sentence: 'it did not run to completion' },
      detail: 'frost',
      showsResult: false,
    },
  ],
] as const)('it reports %s as a settled action', (_title, result, expected) => {
  const ctx = setupTest();

  expect(ctx.pickText(result)).toStrictEqual({ kind: 'settled', ...expected });
});

test.each(['unreachable', 'revoked', 'diverged'] as const)(
  'it leaves the late %s result to the regular tools wording',
  (kind) => {
    const ctx = setupTest();

    expect(ctx.pickText(buildLateResult(kind))).toStrictEqual({ kind: 'result' });
  },
);

test.each(['asked', 'stopped'] as const)(
  'it waits on an action whose result is still %s',
  (kind) => {
    const ctx = setupTest();

    expect(ctx.pickText(buildLateResult(kind))).toStrictEqual({
      kind: 'wait',
      reason: 'the action has not settled yet',
    });
  },
);
