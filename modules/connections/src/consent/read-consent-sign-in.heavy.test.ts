import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startGoogleConnections } from '../test-utils/start-google-connections';

async function setupTest() {
  const ctx = await startGoogleConnections();

  return { ...ctx, read: ctx.connections.readConsentSignIn };
}

test('#readConsentSignIn reads a consent that names no connection as new, with the hash of its state', async () => {
  const ctx = await setupTest();
  const started = await ctx.start('session-a');
  const signIn = await ctx.read({ deviceSessionID: 'session-a', state: started.state });

  expect(signIn).toStrictEqual({
    stateHash: new Bun.CryptoHasher('sha256').update(started.state).digest('hex'),
    isNew: true,
  });
});

test('#readConsentSignIn reads a consent again for a connection as not new', async () => {
  const ctx = await setupTest();
  const first = await ctx.connect('code-work');

  invariant(first.kind === 'finished', 'the first consent finishes');

  const started = await ctx.start('session-a', first.connection);
  const signIn = await ctx.read({ deviceSessionID: 'session-a', state: started.state });

  expect(signIn).toStrictEqual({
    stateHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
    isNew: false,
  });
});

test('#readConsentSignIn leaves the consent to finish after it reads', async () => {
  const ctx = await setupTest();
  const started = await ctx.start('session-a');

  await ctx.read({ deviceSessionID: 'session-a', state: started.state });

  const result = await ctx.finish('session-a', started.state);

  expect(result.kind).toBe('finished');
});

test.each([
  { title: 'a state that no request holds', session: 'session-a', state: 'unknown-state' },
  { title: 'a state that another device session started', session: 'session-b', state: null },
])('#readConsentSignIn reads $title as null', async (row) => {
  const ctx = await setupTest();
  const started = await ctx.start('session-a');

  const signIn = await ctx.read({
    deviceSessionID: row.session,
    state: row.state ?? started.state,
  });

  expect(signIn).toBeNull();
});

test('#readConsentSignIn reads a consent that finished as null', async () => {
  const ctx = await setupTest();
  const started = await ctx.start('session-a');

  await ctx.finish('session-a', started.state);

  const signIn = await ctx.read({ deviceSessionID: 'session-a', state: started.state });

  expect(signIn).toBeNull();
});

test('#readConsentSignIn reads a consent that lapsed as null', async () => {
  const ctx = await setupTest();
  const started = await ctx.start('session-a');

  ctx.clock.advance(started.expiresAt - ctx.clock.now() + 1);

  const signIn = await ctx.read({ deviceSessionID: 'session-a', state: started.state });

  expect(signIn).toBeNull();
});
