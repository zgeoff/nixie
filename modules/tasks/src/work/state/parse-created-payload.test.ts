import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseCreatedPayload } from './parse-created-payload.ts';

test('it reads what was stored, and drops a field it does not know', () => {
  expect(parseCreatedPayload({ name: 'Sow', brief: 'Sow peas.', stale: true })).toStrictEqual({
    name: 'Sow',
    brief: 'Sow peas.',
  });
});

test.each([
  [{ brief: 'Sow peas.' }, 'name'],
  [{ name: 'Sow', brief: 4 }, 'brief'],
  [null, 'content'],
])('it refuses %o, and names the kind and the field', (payload, field) => {
  expect(() => parseCreatedPayload(payload)).toThrowWithMessage(
    UnreadableEventError,
    `tasks.created has no usable ${field}`,
  );
});
