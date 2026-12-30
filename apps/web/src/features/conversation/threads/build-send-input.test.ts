import { expect, test } from 'bun:test';
import { buildSendInput } from './build-send-input.ts';

test('it keeps the attached file IDs, pasted spans and seen participants with the send', () => {
  const input = buildSendInput({
    about: { type: 'conversation.thread', id: 'orchard' },
    text: 'Check this sketch.',
    pasted: [{ start: 11, end: 17, source: 'dropped' }],
    files: ['file-sketch'],
    zone: 'UTC',
    writtenAtMs: 1_800_000_000_000,
    fields: { membershipVersion: 3 },
  });

  expect(input).toStrictEqual({
    threadID: 'orchard',
    message: 'Check this sketch.',
    pasted: [{ start: 11, end: 17, source: 'dropped' }],
    files: ['file-sketch'],
    zone: 'UTC',
    writtenAtMs: 1_800_000_000_000,
    membershipVersion: 3,
  });
});
