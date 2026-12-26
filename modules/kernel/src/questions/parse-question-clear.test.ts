import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseQuestionClear } from './parse-question-clear.ts';

test.each([
  [
    'kernel.question-raised',
    {
      actionID: 'action-1',
      reason: 'ruling',
      reasonJSON: '{}',
      sendID: null,
      choicesJSON: '[]',
      expiresAtMs: null,
      expirySource: null,
      descriptionVersion: null,
      deadlineMs: null,
    },
  ],
  [
    'kernel.question-raised',
    {
      actionID: 'action-1',
      reason: 'unknown-send',
      reasonJSON: '{}',
      sendID: 'send-1',
      choicesJSON: '[]',
      expiresAtMs: 9,
      expirySource: 'policy',
      descriptionVersion: 'v-1',
      uses: [{ type: 'garden.bed', id: 'bed-1' }],
      deadlineMs: 9,
    },
  ],
  ['kernel.question-answered', { choice: 'approve', byActorID: 'owner', presenceJSON: 'null' }],
  [
    'kernel.question-answered',
    { choice: 'approve', byActorID: 'owner', presenceJSON: 'null', givenAtMs: 5 },
  ],
  ['kernel.question-expired', { source: 'operation' }],
  ['kernel.question-withdrawn', { byJSON: '{"kind":"asker"}' }],
  ['kernel.question-put-off', { untilMs: 9, expiresAtMs: null, expirySource: null }],
  ['kernel.question-seen', { atMs: 5 }],
  ['kernel.held-answer-dropped', {}],
  [
    'kernel.held-answer-dropped',
    { reopened: { atMs: 5, expiresAtMs: 9, expirySource: 'operation' } },
  ],
] as const)('it reads the fields of %s %o', (kind, stored) => {
  const read: unknown = parseQuestionClear(kind, stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know', () => {
  const clear = parseQuestionClear('kernel.question-seen', { atMs: 5, stale: true });

  expect(clear).toStrictEqual({ atMs: 5 });
});

test.each([
  ['kernel.question-raised', { actionID: 'action-1', reason: 'whim' }, 'reason'],
  [
    'kernel.question-raised',
    {
      actionID: 'action-1',
      reason: 'ruling',
      reasonJSON: '{}',
      sendID: null,
      choicesJSON: '[]',
      expiresAtMs: null,
      expirySource: null,
      descriptionVersion: null,
    },
    'deadlineMs',
  ],
  ['kernel.question-answered', { choice: 'approve', byActorID: 'owner' }, 'presenceJSON'],
  ['kernel.question-expired', {}, 'source'],
  ['kernel.question-withdrawn', { byJSON: null }, 'byJSON'],
  ['kernel.question-put-off', { untilMs: 9, expiresAtMs: null }, 'expirySource'],
  ['kernel.question-seen', { atMs: 'noon' }, 'atMs'],
  ['kernel.held-answer-dropped', { reopened: { atMs: 5 } }, 'reopened.expiresAtMs'],
] as const)('it refuses %s with %o, and names the field', (kind, stored, field) => {
  expect(() => parseQuestionClear(kind, stored)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
