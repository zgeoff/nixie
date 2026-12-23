import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseHeldAnswer } from './parse-held-answer.ts';

test.each([
  {
    actor: { id: 'owner', label: 'Owner' },
    presence: null,
    cause: [],
    answer: { questionID: 'q-1', choice: 'approve', seenDescriptionVersion: null },
  },
  {
    actor: { id: 'owner', label: 'Owner' },
    presence: { transport: 'http', evidence: { tap: true } },
    cause: [{ type: 'garden.visit', id: 'visit-1' }],
    answer: {
      questionID: 'q-1',
      choice: 'approve',
      seenDescriptionVersion: 'v-1',
      edits: [{ path: ['beds', 0], value: 'north' }],
    },
  },
])('it reads the held answer %o', (stored) => {
  const read: unknown = parseHeldAnswer(stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know, at every level', () => {
  const answer = { questionID: 'q-1', choice: 'approve', seenDescriptionVersion: null };

  const held = parseHeldAnswer({
    actor: { id: 'owner', label: 'Owner', stale: true },
    presence: null,
    cause: [],
    answer: { ...answer, stale: true },
    stale: true,
  });

  expect(held).toStrictEqual({
    actor: { id: 'owner', label: 'Owner' },
    presence: null,
    cause: [],
    answer,
  });
});

test.each([
  [{}, 'actor'],
  [{ actor: { id: 'owner', label: 'Owner' }, presence: null }, 'cause'],
  [{ actor: { id: 'owner', label: 'Owner' }, presence: null, cause: [] }, 'answer'],
  [
    {
      actor: { id: 'owner', label: 'Owner' },
      presence: null,
      cause: [],
      answer: { questionID: 'q-1' },
    },
    'answer.choice',
  ],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseHeldAnswer(stored)).toThrowWithMessage(
    UnreadableEventError,
    `kernel.answer-held has no usable ${field}`,
  );
});
