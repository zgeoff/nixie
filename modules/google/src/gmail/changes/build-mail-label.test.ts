import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const accountID = await host.connect(
    { subject: '1001', address: 'robin@library.example' },
    { leftOut: ['calendar', 'calendar-list', 'drive'] },
  );

  const mailbox = host.google.gmail.open('robin@library.example');
  const googleID = mailbox.deliver({ subject: 'The ladder' });

  const listed = await host.act('google.mail-search', { query: 'ladder' });

  invariant(listed.kind === 'done', 'the search worked');

  const thread = z.object({ threadID: z.string() });
  const found = z.object({ messages: z.array(thread) }).parse(listed.value);

  return {
    ...host,
    accountID,
    mailbox,
    threadID: found.messages[0]?.threadID ?? '',
    readLabels: () => mailbox.messages.get(googleID)?.labels,
  };
}

test('it puts labels on a thread, makes a missing one, and archives it as read', async () => {
  const ctx = await setupTest();

  ctx.mailbox.labels.set('Garden', 'Label_9');

  const changed = await ctx.act('google.mail-label', {
    threadIDs: [ctx.threadID],
    add: ['garden', 'Ladders', 'starred'],
    remove: ['INBOX', 'unread', 'No such label'],
  });

  expect(changed).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      threadIDs: [ctx.threadID],
      createdLabels: ['Ladders'],
    },
  });

  expect(ctx.readLabels()).toStrictEqual(['Label_9', 'Label_2', 'STARRED']);
});

test('it makes a label whose name holds only spaces, and keeps them', async () => {
  const ctx = await setupTest();
  const changed = await ctx.act('google.mail-label', { threadIDs: [ctx.threadID], add: ['   '] });

  expect(changed).toMatchObject({ kind: 'done', value: { createdLabels: ['   '] } });
  expect([...ctx.mailbox.labels.keys()]).toContain('   ');
});

test('it asks you about a change of labels while Google stays silent', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (_request, when) => when === 'before';

  await ctx.actOverTime('google.mail-label', { threadIDs: [ctx.threadID], add: ['Garden'] });

  // The third try starts, hears nothing and gives up.
  await ctx.advance(120_000);
  await ctx.advance(60_000);
  await ctx.advance(30_000);

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
});

test.each([
  ['no label', {}],
  ['one label twice', { add: ['Garden'], remove: ['GARDEN'] }],
  ['the trash', { add: ['Trash'] }],
  ['the trash with spaces around it', { add: [' Trash '] }],
  ['an empty name', { add: [''] }],
])('it refuses %s', async (_name, change) => {
  const ctx = await setupTest();
  const changed = await ctx.act('google.mail-label', { threadIDs: [ctx.threadID], ...change });

  expect(changed.kind).toBe('invalid');
});

test('it refuses a thread that nixie never showed', async () => {
  const ctx = await setupTest();
  const changed = await ctx.act('google.mail-label', { threadIDs: ['b8f0c1d2'], add: ['Garden'] });

  expect(changed).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-item' } });
});

test.each([
  ['something', { add: ['Ladders'] }, { mayHaveGone: true as const }],
  ['nothing', { remove: ['INBOX'] }, {}],
])('it says that it changed %s before Gmail missed the thread', async (_name, change, left) => {
  const ctx = await setupTest();

  ctx.mailbox.messages.clear();

  const changed = await ctx.act('google.mail-label', { threadIDs: [ctx.threadID], ...change });

  invariant(changed.kind === 'sent', `it ended ${changed.kind}`);

  expect(changed.outcome).toStrictEqual({
    kind: 'failed',
    reason: 'Gmail no longer has one of these threads.',
    ...left,
  });
});

test('it asks to try again later when Google refuses a sign-in that still renews', async () => {
  const ctx = await setupTest();

  ctx.google.answers.set('https://gmail.googleapis.com/gmail/v1/users/me/labels', () =>
    Response.json({}, { status: 401 }),
  );

  const changed = await ctx.act('google.mail-label', {
    threadIDs: [ctx.threadID],
    add: ['Garden'],
  });

  expect(changed).toMatchObject({
    outcome: { kind: 'failed', reason: expect.stringContaining('try again later') },
  });
});
