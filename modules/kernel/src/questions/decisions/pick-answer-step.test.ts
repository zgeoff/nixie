import { expect, test } from 'bun:test';
import type { AnswerSnapshot } from './pick-answer-step.ts';
import { pickAnswerStep } from './pick-answer-step.ts';

function setupTest() {
  const question: AnswerSnapshot = {
    state: 'open',
    expiry: { atMs: 10_000, source: 'operation' },
    deadlineMs: 10_000,
    target: 'action',
    choices: [
      { choice: 'approve', label: 'Approve', takesEdits: true },
      { choice: 'reject', label: 'Reject' },
      { choice: 'later', label: 'Ask me later' },
    ],
  };

  const descriptions = {
    drawn: { kind: 'drawn', version: 'v1', value: { sentence: 'Fetch the page', fields: [] } },
    failed: { kind: 'failed' },
    none: null,
  } as const;

  return { question, descriptions };
}

test.each([
  {
    name: 'closed for an answered question',
    question: { state: 'answered' },
    answer: { choice: 'approve', seenDescriptionVersion: 'v1' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'closed' },
  },
  {
    name: 'expire at its expiry time',
    question: {},
    answer: { choice: 'approve', seenDescriptionVersion: 'v1' },
    facts: { nowMs: 10_000, input: 'present', current: 'drawn' },
    expected: { kind: 'expire', source: 'operation' },
  },
  {
    name: 'withdraw once the input is erased',
    question: {},
    answer: { choice: 'approve', seenDescriptionVersion: 'v1' },
    facts: { nowMs: 1000, input: 'erased', current: 'none' },
    expected: { kind: 'withdraw-erased' },
  },
  {
    name: 'invalid for a choice not offered',
    question: {},
    answer: { choice: 'retry', seenDescriptionVersion: 'v1' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: {
      kind: 'invalid',
      issues: [{ path: ['choice'], message: 'choose one of: approve, reject, later' }],
    },
  },
  {
    name: 'invalid for edits on a choice that takes none',
    question: {},
    answer: {
      choice: 'reject',
      seenDescriptionVersion: 'v1',
      edits: [{ path: ['url'], value: 'x' }],
    },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'invalid', issues: [{ path: ['edits'], message: 'reject takes no edits' }] },
  },
  {
    name: 'stale when the redraw differs from the version seen',
    question: {},
    answer: { choice: 'approve', seenDescriptionVersion: 'v0' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'stale', current: { sentence: 'Fetch the page', fields: [] } },
  },
  {
    name: 'invalid for an approval once the description fails to draw',
    question: {},
    answer: { choice: 'approve', seenDescriptionVersion: 'v1' },
    facts: { nowMs: 1000, input: 'present', current: 'failed' },
    expected: {
      kind: 'invalid',
      issues: [
        {
          path: ['choice'],
          message: 'the action can no longer be described, so it can only be rejected or dropped',
        },
      ],
    },
  },
  {
    name: 'approve-action for an approval of the version seen',
    question: {},
    answer: { choice: 'approve', seenDescriptionVersion: 'v1' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'approve-action' },
  },
  {
    name: 'reject-action for a rejection of a stale description',
    question: {},
    answer: { choice: 'reject', seenDescriptionVersion: 'v0' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'reject-action' },
  },
  {
    name: 'attempt for an approval of a send question',
    question: { target: 'attempt' },
    answer: { choice: 'approve', seenDescriptionVersion: 'v1' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'attempt', choice: 'approve' },
  },
  {
    name: 'unknown-send for a drop with no expiry',
    question: {
      expiry: null,
      target: 'unknown-send',
      choices: [
        { choice: 'retry', label: 'Try again' },
        { choice: 'drop', label: 'Drop it' },
      ],
    },
    answer: { choice: 'drop', seenDescriptionVersion: null },
    facts: { nowMs: 99_000, input: 'present', current: 'drawn' },
    expected: { kind: 'unknown-send', choice: 'drop' },
  },
  {
    name: 'a rejection of a question whose description failed to draw',
    question: { choices: [{ choice: 'reject', label: 'Reject' }] },
    answer: { choice: 'reject', seenDescriptionVersion: null },
    facts: { nowMs: 1000, input: 'present', current: 'failed' },
    expected: { kind: 'reject-action' },
  },
  {
    name: 'stale for an approval that names no version once the description draws',
    question: {},
    answer: { choice: 'approve', seenDescriptionVersion: null },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'stale', current: { sentence: 'Fetch the page', fields: [] } },
  },
  {
    name: 'invalid for an attempt approval of a send whose description failed to draw',
    question: { target: 'attempt' },
    answer: { choice: 'approve', seenDescriptionVersion: null },
    facts: { nowMs: 1000, input: 'present', current: 'failed' },
    expected: {
      kind: 'invalid',
      issues: [
        {
          path: ['choice'],
          message: 'the action can no longer be described, so it can only be rejected or dropped',
        },
      ],
    },
  },
  {
    name: 'invalid for an approval of a held input that cannot run, naming why',
    question: {},
    answer: { choice: 'approve', seenDescriptionVersion: 'v1' },
    facts: {
      nowMs: 1000,
      input: { unreadable: 'garden.plant is not installed in this host' },
      current: 'none',
    },
    expected: {
      kind: 'invalid',
      issues: [
        {
          path: ['choice'],
          message:
            'garden.plant is not installed in this host, so the action can only be rejected or dropped',
        },
      ],
    },
  },
  {
    name: 'reject-action for a rejection of a held input that cannot run',
    question: {},
    answer: { choice: 'reject', seenDescriptionVersion: null },
    facts: {
      nowMs: 1000,
      input: { unreadable: 'garden.plant is not installed in this host' },
      current: 'none',
    },
    expected: { kind: 'reject-action' },
  },
  {
    name: 'reject-action for a rejection with a note',
    question: {},
    answer: { choice: 'reject', seenDescriptionVersion: 'v1', note: 'Not the roses.' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'reject-action' },
  },
  {
    name: 'invalid for a note on an approval',
    question: {},
    answer: { choice: 'approve', seenDescriptionVersion: 'v1', note: 'Go ahead.' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'invalid', issues: [{ path: ['note'], message: 'approve takes no note' }] },
  },
  {
    name: 'later for a time ahead and before the deadline',
    question: {},
    answer: {
      choice: 'later',
      seenDescriptionVersion: null,
      laterUntilMs: 5000,
      note: 'After lunch.',
    },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'later', untilMs: 5000 },
  },
  {
    name: 'invalid for a later with no time',
    question: {},
    answer: { choice: 'later', seenDescriptionVersion: null },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: {
      kind: 'invalid',
      issues: [
        {
          path: ['laterUntilMs'],
          message: 'later takes a time to ask again, and nothing else does',
        },
      ],
    },
  },
  {
    name: 'invalid for a time to ask again on a rejection',
    question: {},
    answer: { choice: 'reject', seenDescriptionVersion: null, laterUntilMs: 5000 },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: {
      kind: 'invalid',
      issues: [
        {
          path: ['laterUntilMs'],
          message: 'later takes a time to ask again, and nothing else does',
        },
      ],
    },
  },
  {
    name: 'invalid for a later in the past',
    question: {},
    answer: { choice: 'later', seenDescriptionVersion: null, laterUntilMs: 1000 },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: {
      kind: 'invalid',
      issues: [{ path: ['laterUntilMs'], message: 'the time to ask again must be ahead' }],
    },
  },
  {
    name: 'invalid for a later at the deadline',
    question: {},
    answer: { choice: 'later', seenDescriptionVersion: null, laterUntilMs: 10_000 },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: {
      kind: 'invalid',
      issues: [
        {
          path: ['laterUntilMs'],
          message: "the time to ask again must come before the action's deadline",
        },
      ],
    },
  },
  {
    name: 'invalid for a later more than 30 days ahead',
    question: { expiry: null, deadlineMs: null },
    answer: {
      choice: 'later',
      seenDescriptionVersion: null,
      laterUntilMs: 1000 + 30 * 24 * 60 * 60 * 1000 + 1,
    },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: {
      kind: 'invalid',
      issues: [
        { path: ['laterUntilMs'], message: 'the time to ask again must be at most 30 days ahead' },
      ],
    },
  },
  {
    name: 'later for exactly 30 days ahead with no deadline',
    question: { expiry: null, deadlineMs: null },
    answer: {
      choice: 'later',
      seenDescriptionVersion: null,
      laterUntilMs: 1000 + 30 * 24 * 60 * 60 * 1000,
    },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'later', untilMs: 1000 + 30 * 24 * 60 * 60 * 1000 },
  },
  {
    name: 'unknown-send for a send that happened once its input is erased',
    question: {
      expiry: null,
      target: 'unknown-send',
      choices: [
        { choice: 'happened', label: 'It happened' },
        { choice: 'drop', label: 'Drop it' },
      ],
    },
    answer: { choice: 'happened', seenDescriptionVersion: null },
    facts: { nowMs: 1000, input: 'erased', current: 'none' },
    expected: { kind: 'unknown-send', choice: 'happened' },
  },
  {
    name: 'unknown-send for a send that happened once its operation has gone',
    question: {
      expiry: null,
      target: 'unknown-send',
      choices: [
        { choice: 'retry', label: 'Send it again' },
        { choice: 'happened', label: 'It happened' },
      ],
    },
    answer: { choice: 'happened', seenDescriptionVersion: 'kept/e-1' },
    facts: {
      nowMs: 1000,
      input: { unreadable: 'garden.plant is not installed in this host' },
      current: 'none',
    },
    expected: { kind: 'unknown-send', choice: 'happened' },
  },
  {
    name: 'unknown-send for a send that happened once its description fails to draw',
    question: {
      expiry: null,
      target: 'unknown-send',
      choices: [{ choice: 'happened', label: 'It happened' }],
    },
    answer: { choice: 'happened', seenDescriptionVersion: null },
    facts: { nowMs: 1000, input: 'present', current: 'failed' },
    expected: { kind: 'unknown-send', choice: 'happened' },
  },
  {
    name: 'stale for a send that happened when the redraw differs from the version seen',
    question: {
      expiry: null,
      target: 'unknown-send',
      choices: [{ choice: 'happened', label: 'It happened' }],
    },
    answer: { choice: 'happened', seenDescriptionVersion: 'v0' },
    facts: { nowMs: 1000, input: 'present', current: 'drawn' },
    expected: { kind: 'stale', current: { sentence: 'Fetch the page', fields: [] } },
  },
  {
    name: 'invalid for sending again once the input is erased',
    question: {
      expiry: null,
      target: 'unknown-send',
      choices: [
        { choice: 'retry', label: 'Send it again' },
        { choice: 'happened', label: 'It happened' },
      ],
    },
    answer: { choice: 'retry', seenDescriptionVersion: null },
    facts: { nowMs: 1000, input: 'erased', current: 'none' },
    expected: {
      kind: 'invalid',
      issues: [
        {
          path: ['choice'],
          message:
            'the action was forgotten, so its send can only be marked as happened or dropped',
        },
      ],
    },
  },
  {
    name: 'invalid for sending again once the operation has gone, naming why',
    question: {
      expiry: null,
      target: 'unknown-send',
      choices: [{ choice: 'retry', label: 'Send it again' }],
    },
    answer: { choice: 'retry', seenDescriptionVersion: 'kept/e-1' },
    facts: {
      nowMs: 1000,
      input: { unreadable: 'garden.plant is not installed in this host' },
      current: 'none',
    },
    expected: {
      kind: 'invalid',
      issues: [
        {
          path: ['choice'],
          message:
            'garden.plant is not installed in this host, so its send can only be marked as happened or dropped',
        },
      ],
    },
  },
] as const)('#pickAnswerStep gives $name', (row) => {
  const ctx = setupTest();

  const facts = {
    nowMs: row.facts.nowMs,
    input: row.facts.input,
    current: ctx.descriptions[row.facts.current],
    canRetry: true,
  };

  expect(pickAnswerStep({ ...ctx.question, ...row.question }, row.answer, facts)).toStrictEqual(
    row.expected,
  );
});

test('#pickAnswerStep refuses to send again a send whose time has passed', () => {
  const ctx = setupTest();

  const step = pickAnswerStep(
    {
      ...ctx.question,
      target: 'unknown-send',
      choices: [{ choice: 'retry', label: 'Send it again' }],
    },
    { choice: 'retry', seenDescriptionVersion: 'v1' },
    { nowMs: 1000, input: 'present', current: ctx.descriptions.drawn, canRetry: false },
  );

  expect(step).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['choice'], message: 'the time to send it again has passed' }],
  });
});
