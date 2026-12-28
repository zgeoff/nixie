import { expect, test } from 'bun:test';
import type { ActionResult } from '@heynixie/kernel';
import { buildLateResult } from '../test-utils/build-late-result.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';
import type { LateSettled } from './pick-late-notice-text.ts';

function setupTest() {
  return {
    pickText: (result: ActionResult, facts: Pick<LateSettled, 'question' | 'later'> = {}) =>
      pickLateNoticeText(
        { toolName: 'garden_prune', ownerName: 'Robin', result, ...facts },
        (atMs) => `the time ${String(atMs)}`,
      ),
  };
}

test.each([
  [
    'sending',
    'Robin approved your call to garden_prune, and nixie is still sending it. A message tells you how it went.',
  ],
  ['withdrawn', 'Your call to garden_prune was withdrawn, so it did not run.'],
] as const)('it keeps one sentence of its own for a held call that is %s', (kind, expected) => {
  const ctx = setupTest();

  expect(ctx.pickText(buildLateResult(kind))).toStrictEqual({
    kind: 'text',
    text: expected,
    type: 'outcome',
  });
});

test('it names the proposal that was approved, while its send still goes on', () => {
  const ctx = setupTest();

  expect(ctx.pickText(buildLateResult('sending'), { question: { shortID: 'q7' } })).toStrictEqual({
    kind: 'text',
    text: 'Robin approved your proposal `q7` (garden_prune), and nixie is still sending it. A message tells you how it went.',
    type: 'outcome',
  });
});

test('it words an approved call whose input no longer fits, and shows what is wrong with it', () => {
  const ctx = setupTest();

  expect(ctx.pickText(buildLateResult('invalid'))).toStrictEqual({
    kind: 'text',
    text: 'Robin approved your call to garden_prune, but its input no longer fits.',
    type: 'outcome',
    showsResult: true,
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
    text: 'What your proposal `qst_1` (garden_prune) acts on changed, so it did not run. Look at it again, and make a new call if you still want it.',
    type: 'outcome',
  });
});

test.each([
  [
    'changed',
    { kind: 'changed', subject: { type: 'garden.bed', id: 'b-1' } },
    'What your call to garden_prune acts on changed, so it did not run. Look at it again, and make a new call if you still want it.',
  ],
  [
    'was forgotten in an earlier release',
    { kind: 'forget', subject: { type: 'garden.bed', id: 'b-1' } },
    'nixie withdrew your call to garden_prune when a record was forgotten, so it did not run.',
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
  ['with no note', {}, 'Robin declined your proposal `q7` (garden_prune), so it did not run.'],
  [
    'with the note word for word',
    { note: 'Prune it in autumn instead.' },
    'Robin declined your proposal `q7` (garden_prune), so it did not run. Prune it in autumn instead.',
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
    text: 'The time your proposal `q7` (garden_prune) was for passed before Robin answered, so it did not run.',
    type: 'approval',
  });
});

test('it says that a question the owner never answered in time did not run, and names the call', () => {
  const ctx = setupTest();

  expect(ctx.pickText(buildLateResult('expired'), { question: { shortID: 'q7' } })).toStrictEqual({
    kind: 'text',
    text: 'Robin did not answer your proposal `q7` (garden_prune) in time, so it did not run.',
    type: 'approval',
  });
});

test.each([
  [
    'put off',
    { shortID: 'q7', untilMs: 5000, isBack: false },
    'Robin put off your proposal `q7` until the time 5000. It is not answered yet.',
  ],
  [
    'put off with a note',
    { shortID: 'q7', untilMs: 5000, isBack: false, note: 'After the frost.' },
    'Robin put off your proposal `q7` until the time 5000. It is not answered yet. After the frost.',
  ],
  [
    'back',
    { shortID: 'q7', untilMs: 5000, isBack: true },
    'Your proposal `q7` is waiting for an answer again.',
  ],
] as const)('it words a question the owner %s', (_title, later, expected) => {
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
      detail: 'frost',
      showsResult: false,
    },
  ],
  [
    'a send Robin dropped',
    { ...buildLateResult('sent'), outcome: { kind: 'abandoned', by: 'owner' } },
    {
      status: 'failed',
      failure: 'Robin dropped it',
      showsResult: false,
    },
  ],
  [
    'a send that a rule or a stop held back',
    { ...buildLateResult('sent'), outcome: { kind: 'abandoned', by: 'ruling' } },
    {
      status: 'failed',
      failure:
        'nixie held this call back before it went. A rule refused it, or Robin stopped the conversation',
      showsResult: false,
    },
  ],
  [
    'a send given up for a stop',
    { ...buildLateResult('sent'), outcome: { kind: 'abandoned', by: 'stop' } },
    {
      status: 'failed',
      failure: 'the work it belonged to stopped',
      showsResult: false,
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
      failure: 'the time to send it had passed, so it was not sent',
      showsResult: false,
    },
  ],
  [
    'a send Robin dropped after it may have gone',
    {
      ...buildLateResult('sent'),
      outcome: { kind: 'abandoned', by: 'owner', mayHaveGone: true },
    },
    {
      status: 'unknown',
      failure: 'Robin dropped it',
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
      failure: 'a rule refused it',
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
      failure: 'the work it belonged to stopped',
      showsResult: false,
      mayHaveGone: true,
    },
  ],
  [
    'refused',
    buildLateResult('refused'),
    {
      status: 'failed',
      failure: 'the tool refused it',
      showsResult: true,
    },
  ],
  [
    'denied',
    buildLateResult('denied'),
    {
      status: 'failed',
      failure: 'a rule refused it',
      showsResult: true,
    },
  ],
  [
    'failed',
    buildLateResult('failed'),
    {
      status: 'failed',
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
