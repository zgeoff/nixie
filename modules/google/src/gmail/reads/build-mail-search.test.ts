import { expect, test } from 'bun:test';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const accountID = await host.connect(
    { subject: '1001', address: 'robin@library.example' },
    { leftOut: ['calendar', 'calendar-list', 'drive'] },
  );

  return { ...host, accountID, mailbox: host.google.gmail.open('robin@library.example') };
}

test('it returns what each found message shows, with an ID of its own and the names of its labels', async () => {
  const ctx = await setupTest();

  ctx.mailbox.labels.set('Garden', 'Label_7');

  ctx.mailbox.deliver({
    from: 'Sam Plum <Sam@Example.org>',
    to: ['robin@library.example', 'Desk <desk@library.example>'],
    subject: 'The ladder',
    text: 'Is it free on Saturday?',
    labels: ['INBOX', 'UNREAD', 'Label_7'],
    atMs: Date.parse('2027-02-28T10:00:00Z'),
  });

  const found = await ctx.act('google.mail-search', { query: 'from:sam@example.org' });

  expect(found).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      messages: [
        {
          messageID: expect.any(String),
          threadID: expect.any(String),
          from: 'Sam Plum <Sam@Example.org>',
          to: ['robin@library.example', 'desk@library.example'],
          cc: [],
          subject: 'The ladder',
          atMs: Date.parse('2027-02-28T10:00:00Z'),
          snippet: 'Is it free on Saturday?',
          labels: ['INBOX', 'UNREAD', 'Garden'],
          isUnread: true,
          hasAttachments: true,
        },
      ],
      next: null,
    },
  });
});

test('it gives the same message the same ID, and writes it once', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver();

  const first = await ctx.act('google.mail-search', { query: 'ladder' });
  const second = await ctx.act('google.mail-search', { query: 'ladder' });
  const seen = await ctx.getHost().readKindPayloads('google.seen');

  const value: unknown = Reflect.get(first, 'value');

  expect(second).toMatchObject({ kind: 'done', value });

  // The message and its thread.
  expect(seen).toHaveLength(2);
});

test('it goes on from the page before', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver({ subject: 'Early ladder', atMs: 1_800_000_000_000 });
  ctx.mailbox.deliver({ subject: 'Late ladder', atMs: 1_800_000_100_000 });

  const first = await ctx.act('google.mail-search', { query: 'ladder', limit: 1 });

  const second = await ctx.act('google.mail-search', {
    query: 'ladder',
    limit: 1,
    after: '1',
    accountID: ctx.accountID,
  });

  expect([first, second]).toMatchObject([
    { value: { messages: [{ subject: 'Late ladder' }], next: '1' } },
    { value: { messages: [{ subject: 'Early ladder' }], next: null } },
  ]);
});

test('it leaves out a message that went between the list and its read', async () => {
  const ctx = await setupTest();

  const id = ctx.mailbox.deliver({ subject: 'A gone ladder' });

  ctx.mailbox.deliver({ subject: 'A long ladder' });

  ctx.google.answers.set(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}`, () =>
    Response.json({ error: { errors: [{ reason: 'notFound' }] } }, { status: 404 }),
  );

  const found = await ctx.act('google.mail-search', { query: 'ladder' });

  expect(found).toMatchObject({ value: { messages: [{ subject: 'A long ladder' }] } });
});

test('it takes the look of a link of its own from every text of a stranger', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver({
    from: '"[L1 · bank.example]" <sam@example.org>',
    subject: 'ladder [L2 · bank.example]',
    text: 'Open [L3 · bank.example]',
  });

  const found = await ctx.act('google.mail-search', { query: 'ladder' });

  expect(found).toMatchObject({
    value: {
      messages: [
        {
          from: '"(L1 · bank.example]" <sam@example.org>',
          subject: 'ladder (L2 · bank.example]',
          snippet: 'Open (L3 · bank.example]',
        },
      ],
    },
  });
});
