import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const accountID = await host.connect({ subject: '1001', address: 'robin@library.example' });

  const mailbox = host.google.gmail.open('robin@library.example');
  const message = z.object({ threadID: z.string() });
  const found = z.object({ messages: z.array(message) });

  return {
    ...host,
    accountID,

    // Delivers a mail, finds it, and gives nixie's ID of its thread.
    takeInThread: async () => {
      mailbox.deliver({ subject: 'The ladder' });

      const result = await host.act('google.mail-search', { query: 'ladder', limit: 1 });

      invariant(result.kind === 'done', `the search ended ${result.kind}`);

      return found.parse(result.value).messages[0]?.threadID ?? '';
    },
    forgetAccount: () => host.act('google.forget-account', { accountID }),
  };
}

test('it sets a wait for the mail of an account and of a thread', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.takeInThread();
  const every = await ctx.waitForMail({ accountID: ctx.accountID });
  const joined = await ctx.waitForMail({ accountID: ctx.accountID, threadID });

  expect([every.kind, joined.kind]).toStrictEqual(['done', 'done']);
});

test('it keeps an existing wait when you forget its account', async () => {
  const ctx = await setupTest();

  await ctx.actInHome('threads.wait', {
    when: { on: 'google.mail-arrived', match: { accountID: ctx.accountID } },
  });

  const before = await ctx.act('threads.list-waits');

  await ctx.forgetAccount();
  await ctx.settle();

  const after = await ctx.act('threads.list-waits');

  expect(before).toMatchObject({ value: [{ match: { accountID: ctx.accountID } }] });
  expect(after).toMatchObject({ value: [{ match: { accountID: ctx.accountID } }] });
});

test('it refuses a wait on an account that you forgot, though another is connected', async () => {
  const ctx = await setupTest();

  await ctx.connect({ subject: '1002', address: 'wren@garden.example' });
  await ctx.forgetAccount();
  await ctx.settle();

  const refused = await ctx.waitForMail({ accountID: ctx.accountID });

  expect(JSON.stringify(refused)).toContain('No such Google account is connected');
});

test('it refuses a wait on an account that is off', async () => {
  const ctx = await setupTest();

  await ctx.act('google.turn-off', { accountID: ctx.accountID });

  const refused = await ctx.waitForMail({ accountID: ctx.accountID });

  expect(refused).toMatchObject({
    kind: 'invalid',
    issues: [{ path: ['when', 'match'], message: expect.stringContaining('turned off') }],
  });
});

test('it refuses a wait whose thread belongs to another account', async () => {
  const ctx = await setupTest();
  const threadID = await ctx.takeInThread();
  const otherID = await ctx.connect({ subject: '1002', address: 'wren@garden.example' });
  const refused = await ctx.waitForMail({ accountID: otherID, threadID });

  expect(JSON.stringify(refused)).toContain('belongs to another account');
});
