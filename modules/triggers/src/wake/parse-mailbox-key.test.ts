import { expect, test } from 'bun:test';
import { buildMailboxKey } from './build-mailbox-key';
import { parseMailboxKey } from './parse-mailbox-key';

test.each([
  { kind: 'own', key: 'mail' },
  { kind: 'own', key: 'inbox:alerts' },
  { kind: 'own', key: 'source:phone' },
  { kind: 'own', key: '100%3A' },
  { kind: 'connection', source: 'gmail', connectionID: 'c-1' },
  { kind: 'source', sourceID: 'phone' },
] as const)('#parseMailboxKey reads back the key of the $kind mailbox', (mailbox) => {
  expect(parseMailboxKey(buildMailboxKey(mailbox))).toStrictEqual(mailbox);
});
