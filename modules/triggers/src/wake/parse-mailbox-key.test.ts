import { expect, test } from 'bun:test';
import { buildMailboxKey } from './build-mailbox-key';
import { parseMailboxKey } from './parse-mailbox-key';

test.each([
  { kind: 'own', key: 'mail' },
  { kind: 'connection', source: 'gmail', connectionID: 'c-1' },
  { kind: 'source', sourceID: 'phone' },
] as const)('#parseMailboxKey reads back the key of the $kind mailbox', (mailbox) => {
  expect(parseMailboxKey(buildMailboxKey(mailbox))).toStrictEqual(mailbox);
});

test('#buildMailboxKey refuses the key of an own mailbox that holds a colon, which would read back as a connection', () => {
  expect(() => buildMailboxKey({ kind: 'own', key: 'inbox:alerts' })).toThrow('holds no colon');
});
