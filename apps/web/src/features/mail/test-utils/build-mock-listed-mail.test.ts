import { expect, test } from 'bun:test';
import { buildMockListedMail } from './build-mock-listed-mail.ts';

test('it builds a mail that arrived, with what the test changes', () => {
  expect(buildMockListedMail({ subject: 'Sunday' })).toStrictEqual({
    mailID: 'mail-1',
    threadID: 'thread-1',
    from: 'sam@example.org',
    subject: 'Sunday',
    atMs: 1_800_000_000_000,
    isUnread: true,
    state: 'received',
  });
});
