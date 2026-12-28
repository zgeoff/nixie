import { expect, test } from 'bun:test';
import { isMailMatch } from './is-mail-match.ts';
import { mailMatch } from './mail-match.ts';

function setupTest() {
  const mail = {
    accountID: 'account-1',
    fromAddress: 'orders@seeds.example',
    subject: 'Your ORDER has shipped',
    threadIDs: new Set(['thread-1']),
    answers: new Set(['sent-1']),
  };

  return { mail };
}

test.each([
  ['the account alone', {}],
  ['the sender in other capitals', { from: ['Orders@Seeds.example'] }],
  ['the domain of the sender in other capitals', { from: ['@Seeds.example'] }],
  ['the domain with a dot at its end', { from: ['@seeds.example.'] }],
  ['one of several senders', { from: ['sam@example.org', '@seeds.example'] }],
  ['a part of the subject', { subject: 'order' }],
  ['the thread', { threadID: 'thread-1' }],
  ['an answer to a mail in its thread', { answersID: 'sent-1' }],
  ['several of them', { from: ['@seeds.example'], subject: 'shipped', threadID: 'thread-1' }],
])('it hears a mail when the wait asks for %s', (_name, asked) => {
  const ctx = setupTest();

  expect(isMailMatch(mailMatch.parse({ accountID: 'account-1', ...asked }), ctx.mail)).toBe(true);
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

  expect(isMailMatch(mailMatch.parse({ accountID: 'account-1', ...asked }), ctx.mail)).toBe(false);
});

test.each([
  ['orders@xn--bcher-kva.example', 'orders@bücher.example'],
  ['orders@Bücher.example', 'orders@xn--bcher-kva.example'],
  ['orders@Bücher.example', '@xn--bcher-kva.example'],
])('it hears a mail from %j when the wait asks for %j', (fromAddress, sender) => {
  const ctx = setupTest();
  const match = mailMatch.parse({ accountID: 'account-1', from: [sender] });

  expect(isMailMatch(match, { ...ctx.mail, fromAddress })).toBe(true);
});

test.each(['@seeds', 'seeds.example', 'Sam <sam@example.org>', '@owner', '@a@seeds.example'])(
  'it refuses the sender %j',
  (sender) => {
    expect(mailMatch.safeParse({ accountID: 'account-1', from: [sender] }).success).toBe(false);
  },
);

test.each([
  [
    '21 senders',
    {
      from: [
        ...Array.from({ length: 20 }, (_, index) => `reader-${String(index)}@example.org`),
        'orders@seeds.example',
      ],
    },
    {},
  ],
  [
    'a subject of 201 characters',
    { subject: `${'a'.repeat(195)} order` },
    { subject: `Your ${'a'.repeat(195)} order` },
  ],
])('it hears a mail when the wait asks for %s', (_name, asked, mail) => {
  const ctx = setupTest();
  const match = mailMatch.parse({ accountID: 'account-1', ...asked });

  expect(isMailMatch(match, { ...ctx.mail, ...mail })).toBe(true);
});

test('it refuses a wait that names no account', () => {
  expect(mailMatch.safeParse({ subject: 'order' }).success).toBe(false);
});
