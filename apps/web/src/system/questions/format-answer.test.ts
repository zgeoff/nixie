import { expect, test } from 'bun:test';
import { formatAnswer } from './format-answer.ts';
import type { AnswerResult } from './types.ts';

test.each<[AnswerResult, string]>([
  [
    { kind: 'answered', result: { kind: 'done', actionID: 'a-1', value: {} } },
    'Approved. nixie ran it.',
  ],
  [
    {
      kind: 'answered',
      result: { kind: 'done', actionID: 'a-1', value: { kind: 'forgotten', mayLeaveQuotes: true } },
    },
    'Approved. nixie ran it. One of its records was damaged, so a message that quotes it may stay.',
  ],
  [
    { kind: 'answered', result: { kind: 'rejected', actionID: 'a-1', byActorID: 'actor-owner' } },
    'Rejected. nixie did not run it.',
  ],
  [
    { kind: 'answered', result: { kind: 'failed', actionID: 'a-1', reason: 'the bed is gone' } },
    'Approved, but it failed when it ran: the bed is gone.',
  ],
  [
    {
      kind: 'answered',
      result: { kind: 'invalid', issues: [{ path: ['bed'], message: 'set bed' }] },
    },
    'Approved, but its input was refused when it ran: set bed.',
  ],
  [
    {
      kind: 'answered',
      result: {
        kind: 'refused',
        actionID: 'a-1',
        refusal: { kind: 'dry' },
        sentence: 'The bed was watered an hour ago, so nothing changed.',
      },
    },
    'Approved, but nixie refused it when it ran. The bed was watered an hour ago, so nothing changed.',
  ],
  [
    {
      kind: 'answered',
      result: {
        kind: 'denied',
        actionID: 'a-1',
        reason: { text: 'no watering after dark', credits: [] },
      },
    },
    'Approved, but a rule now refuses it: no watering after dark.',
  ],
  [
    {
      kind: 'answered',
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'unknown', attempts: 3 },
      },
    },
    'Approved. Whether it went through is unknown. Check before you try it again.',
  ],
  [
    {
      kind: 'answered',
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'failed', reason: 'The tap is shut.' },
      },
    },
    'Approved, but sending it failed: The tap is shut.',
  ],
  [
    {
      kind: 'answered',
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'failed', reason: 'The tap is shut.', mayHaveGone: true },
      },
    },
    'Approved. It may have gone through, and nixie will not try to send it again: The tap is shut. Check before you try it again.',
  ],
  [
    {
      kind: 'answered',
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'abandoned', by: 'stop', mayHaveGone: true },
      },
    },
    'Approved. It may have gone through. nixie will not try to send it again.',
  ],
  [
    {
      kind: 'answered',
      result: { kind: 'sending', actionID: 'a-1', sendID: 's-1' },
    },
    'Approved. nixie is sending it.',
  ],
  [
    {
      kind: 'answered',
      result: {
        kind: 'sending',
        actionID: 'a-1',
        sendID: 's-1',
        heldBy: [
          { subject: { type: 'kernel.all', id: 'all' }, reason: 'kernel.paused', sinceMs: 1 },
        ],
      },
    },
    'Approved. nixie sends it once the hold ends.',
  ],
  [
    {
      kind: 'answered',
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true },
      },
    },
    'Approved. It may have gone through, and nixie will not try to send it again: it got no answer. Check before you try it again.',
  ],
  [
    {
      kind: 'closed',
      state: {
        kind: 'answered',
        byActorID: 'actor-owner',
        choice: 'reject',
        atMs: 1,
        presence: null,
        answeredFrom: null,
      },
      result: null,
    },
    'It was already answered: rejected.',
  ],
  [
    {
      kind: 'closed',
      state: { kind: 'expired', source: 'policy', atMs: 1 },
      result: null,
    },
    'Nobody answered it in time, so nothing ran.',
  ],
  [
    {
      kind: 'closed',
      state: {
        kind: 'answered',
        byActorID: 'actor-owner',
        choice: 'approve',
        atMs: 1,
        presence: null,
        answeredFrom: null,
      },
      result: {
        kind: 'failed',
        actionID: 'a-1',
        reason:
          'nixie stopped after it began this approved action, so part of it may have run. nixie will not run it again on its own; check what it did.',
      },
    },
    'It was already answered. Approved, but it failed when it ran: nixie stopped after it began this approved action, so part of it may have run. nixie will not run it again on its own; check what it did.',
  ],
  [
    {
      kind: 'held',
      by: [
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: 'kernel.paused',
          sinceMs: 1,
        },
      ],
    },
    'Approved. nixie runs it once the pause or the limit is lifted.',
  ],
  [
    { kind: 'not-run', result: { kind: 'stopped', hasBegun: false } },
    'nixie is stopping, so nothing ran yet. Try again in a moment. It still waits for your answer.',
  ],
  [
    { kind: 'not-run', result: { kind: 'stopped', hasBegun: true } },
    'Approved, but nixie stopped partway through, so part of it may have run, and nixie will not run it again on its own. Check what it did.',
  ],
  [
    {
      kind: 'not-run',
      result: {
        kind: 'denied',
        actionID: 'a-1',
        reason: { text: 'no watering after dark', credits: [] },
      },
    },
    'Approved, but a rule now refuses it: no watering after dark. It still waits for your answer.',
  ],
  [
    { kind: 'unknown', questionID: 'question-1' },
    'nixie has no record of it. It may be gone already.',
  ],
  [
    {
      kind: 'closed',
      state: {
        kind: 'withdrawn',
        by: { kind: 'changed', subject: { type: 'garden.bed', id: 'bed-1' } },
        atMs: 1,
      },
      result: null,
    },
    'It was withdrawn because what it would use changed.',
  ],
  [
    { kind: 'closed', state: { kind: 'withdrawn', by: { kind: 'asker' }, atMs: 1 }, result: null },
    'It was withdrawn before anyone answered.',
  ],
])('it describes the answer %o', (answer, expected) => {
  expect(formatAnswer(answer, 'approve')).toBe(expected);
});

test.each<[string, AnswerResult, string]>([
  [
    'retry',
    { kind: 'answered', result: { kind: 'sending', actionID: 'a-1', sendID: 's-1' } },
    'nixie is trying it again. Activity shows the result when it comes.',
  ],
  [
    'drop',
    {
      kind: 'answered',
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'failed', reason: 'the inbox is full.' },
      },
    },
    'Dropped. Sending it failed: the inbox is full.',
  ],
  [
    'drop',
    {
      kind: 'answered',
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'abandoned', by: 'owner' },
      },
    },
    'Dropped. nixie will not try to send it again.',
  ],
  [
    'retry',
    { kind: 'held', by: [] },
    'nixie tries it again once the pause or the limit is lifted.',
  ],
  ['happened', { kind: 'held', by: [] }, 'nixie settles it once the pause or the limit is lifted.'],
])('it never calls a %p of a send an approval: %o', (choice, answer, expected) => {
  expect(formatAnswer(answer, choice)).toBe(expected);
});

test('it says when a put-off question comes back', () => {
  const untilMs = Date.UTC(2031, 4, 9, 18);

  const shown = new Date(untilMs).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  expect(formatAnswer({ kind: 'later', untilMs }, 'later')).toBe(
    `Put off. nixie asks you again at ${shown}.`,
  );
});
