import type { ListedMail } from '../types.ts';

// A mail that arrived, as mail.list answers it.
export function buildMockListedMail(overrides: Partial<ListedMail> = {}): ListedMail {
  return {
    mailID: 'mail-1',
    threadID: 'thread-1',
    from: 'sam@example.org',
    subject: 'Saturday',
    atMs: 1_800_000_000_000,
    isUnread: true,
    state: 'received',
    ...overrides,
  };
}
