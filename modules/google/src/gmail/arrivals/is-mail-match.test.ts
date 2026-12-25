import { expect, test } from 'bun:test';
import { isMailMatch } from './is-mail-match.ts';
import { mailMatch } from './mail-match.ts';

function setupTest() {
  const mail = {
    accountID: 'account-1',
    fromAddress: 'orders@seeds.example',
    subject: 'Your ORDER has shipped',
    threadID: 'thread-1',
    answers: new Set(['sent-1']),
  };

  return { mail };
}

test.each([
  ['nothing', {}],
  ['the sender in other capitals', { from: ['Orders@Seeds.example'] }],
  ['the domain of the sender in other capitals', { from: ['@Seeds.example'] }],
  ['one of several senders', { from: ['sam@example.org', '@seeds.example'] }],
  ['a part of the subject', { subject: 'order' }],
  ['the account', { accountID: 'account-1' }],
  ['the thread', { threadID: 'thread-1' }],
  ['an answer to a mail in its thread', { answersID: 'sent-1' }],
  ['several of them', { from: ['@seeds.example'], subject: 'shipped', threadID: 'thread-1' }],
])('it hears a mail when the wait asks for %s', (_name, asked) => {
  const ctx = setupTest();

  expect(isMailMatch(mailMatch.parse(asked), ctx.mail)).toBe(true);
});

test.each([
  ['another sender', { from: ['sam@example.org'] }],
  ['an end of the domain', { from: ['@eds.example'] }],
  ['another subject', { subject: 'refund' }],
  ['another account', { accountID: 'account-2' }],
  ['another thread', { threadID: 'thread-2' }],
  ['an answer to another mail', { answersID: 'sent-2' }],
  ['the right sender and another subject', { from: ['@seeds.example'], subject: 'refund' }],
])('it leaves a mail alone when the wait asks for %s', (_name, asked) => {
  const ctx = setupTest();

  expect(isMailMatch(mailMatch.parse(asked), ctx.mail)).toBe(false);
});

test.each(['@seeds', 'seeds.example', '@seeds.example.', 'Sam <sam@example.org>', '@owner'])(
  'it refuses the sender %j',
  (sender) => {
    expect(mailMatch.safeParse({ from: [sender] }).success).toBe(false);
  },
);
