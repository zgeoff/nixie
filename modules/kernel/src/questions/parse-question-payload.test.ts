import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseQuestionPayload } from './parse-question-payload.ts';

test.each([
  ['kernel.question-raised', { descriptionJSON: '{}', reasonJSON: '{}' }],
  ['kernel.question-raised', {}],
  ['kernel.question-put-off', { note: 'After breakfast.' }],
  ['kernel.question-put-off', {}],
] as const)('it reads the fields of %s %o', (kind, stored) => {
  const read: unknown = parseQuestionPayload(kind, stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know', () => {
  const payload = parseQuestionPayload('kernel.question-put-off', { note: 'Later.', stale: true });

  expect(payload).toStrictEqual({ note: 'Later.' });
});

test.each([
  ['kernel.question-raised', { descriptionJSON: 1 }, 'descriptionJSON'],
  ['kernel.question-put-off', { note: null }, 'note'],
] as const)('it refuses %s with %o, and names the field', (kind, stored, field) => {
  expect(() => parseQuestionPayload(kind, stored)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
