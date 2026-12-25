import { expect, test } from 'bun:test';
import { isMailMatch } from './is-mail-match.ts';
import { mailMatch } from './mail-match.ts';

function setupTest() {
  const mail = {
    from: 'orders@seeds.example',
    subject: 'Your ORDER has shipped',
    threadID: 'thread-1',
  };

  return { mail };
}

test.each([
  ['nothing', {}],
  ['the sender in other capitals', { from: ['Orders@Seeds.example'] }],
  ['the domain of the sender', { from: ['@Seeds.example'] }],
  ['one of several senders', { from: ['sam@example.org', '@seeds.example'] }],
  ['a part of the subject', { subject: 'order' }],
  ['the thread', { threadID: 'thread-1' }],
  ['all of them', { from: ['@seeds.example'], subject: 'shipped', threadID: 'thread-1' }],
])('it hears a mail when the wait asks for %s', (_name, asked) => {
  const ctx = setupTest();

  expect(isMailMatch(mailMatch.parse(asked), ctx.mail, false)).toBe(true);
});

test.each([
  ['another sender', { from: ['sam@example.org'] }],
  ['a parent of the domain', { from: ['@example.com'] }],
  ['an end of the domain', { from: ['@eds.example'] }],
  ['another subject', { subject: 'refund' }],
  ['another thread', { threadID: 'thread-2' }],
  ['the right sender and another subject', { from: ['@seeds.example'], subject: 'refund' }],
  ['your own addresses', { from: ['@owner'] }],
])('it leaves a mail alone when the wait asks for %s', (_name, asked) => {
  const ctx = setupTest();

  expect(isMailMatch(mailMatch.parse(asked), ctx.mail, false)).toBe(false);
});

test('it hears a mail whose subject writes an accented letter as two characters', () => {
  const ctx = setupTest();
  const mail = { ...ctx.mail, subject: 'Your Cafe\u0301 receipt' };

  expect(isMailMatch(mailMatch.parse({ subject: 'caf\u00E9' }), mail, false)).toBe(true);
});

test('it hears a mail from one of your own addresses for a wait on @owner', () => {
  const ctx = setupTest();

  expect(isMailMatch(mailMatch.parse({ from: ['@owner'] }), ctx.mail, true)).toBe(true);
});

test.each([
  '@seeds',
  'seeds.example',
  '@seeds.example.',
  'Sam <sam@example.org>',
  '@sub.*.example',
])('it refuses the sender %j', (sender) => {
  expect(mailMatch.safeParse({ from: [sender] }).success).toBe(false);
});
