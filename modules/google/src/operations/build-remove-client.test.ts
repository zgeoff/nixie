import { expect, test } from 'bun:test';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  return {
    ...host,
    robin: { subject: '1001', address: 'robin@library.example' },
    remove: () => host.act('google.remove-client'),
  };
}

test('it removes a client that nothing uses, and connects no account after', async () => {
  const ctx = await setupTest();

  await ctx.setClient();

  const removed = await ctx.remove();
  const connected = await ctx.actInBrowser('google.connect');

  expect({ removed, connected }).toMatchObject({
    removed: { kind: 'done' },
    connected: {
      kind: 'refused',
      refusal: { kind: 'no-client' },
      sentence:
        'No Google client is set. Set the client of your Google project first, on the Google page.',
    },
  });
});

test('it refuses when no client is set', async () => {
  const ctx = await setupTest();
  const removed = await ctx.remove();

  expect(removed).toMatchObject({ kind: 'refused', refusal: { kind: 'no-client' } });
});

test('it keeps a client that an account uses, until you forget the account', async () => {
  const ctx = await setupTest();

  await ctx.setClient();

  const accountID = await ctx.connect(ctx.robin);
  const refused = await ctx.remove();

  await ctx.act('google.forget-account', { accountID });
  await ctx.settle();

  const removed = await ctx.remove();

  expect(refused).toMatchObject({ refusal: { kind: 'client-in-use', by: 'account' } });
  expect(removed.kind).toBe('done');
});

test('it keeps a client that an open sign-in uses, until the sign-in lapses', async () => {
  const ctx = await setupTest();

  await ctx.setClient();
  await ctx.actInBrowser('google.connect');

  const refused = await ctx.remove();

  await ctx.advance(10 * 60_000);

  const removed = await ctx.remove();

  expect(refused).toMatchObject({
    refusal: { kind: 'client-in-use', by: 'sign-in' },
    sentence: 'A sign-in with this client is open. Finish it, or wait 10 minutes until it ends.',
  });

  expect(removed.kind).toBe('done');
});
