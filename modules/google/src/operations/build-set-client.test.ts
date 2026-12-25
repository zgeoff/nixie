import { expect, test } from 'bun:test';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  return {
    ...host,
    robin: { subject: '1001', address: 'robin@library.example' },
    set: (clientID: string, clientSecret = 'client-secret-marrow') =>
      host.act('google.set-client', { clientID, clientSecret }),
  };
}

test('it sets a client, and shows it beside what the client needs to know of nixie', async () => {
  const ctx = await setupTest();

  await ctx.set('plots-1.apps.googleusercontent.com');

  const setup = await ctx.act('google.read-setup');

  expect(setup).toMatchObject({
    kind: 'done',
    value: {
      returnURL: 'https://nixie.example.org/sign-in/return',
      origin: 'https://nixie.example.org',
      clientID: 'plots-1.apps.googleusercontent.com',
    },
  });
});

test('it keeps the secret of a client only where secrets are kept', async () => {
  const ctx = await setupTest();

  await ctx.set('plots-1.apps.googleusercontent.com');

  const events = await ctx.getHost().readOpenedLog();

  const others = events.filter((event) => !event.envelope.kind.startsWith('secrets.'));
  const text = JSON.stringify(others);

  expect(text).toContain('plots-1.apps.googleusercontent.com');
  expect(text).not.toContain('client-secret-marrow');
});

test.each([
  ['an ID of another form', 'plots-1.example.org', 'client-secret-marrow'],
  ['the secret in the box of the ID', 'client-secret-marrow', 'client-secret-marrow'],
  ['a secret with a space', 'plots-1.apps.googleusercontent.com', 'client-secret marrow'],
  ['a secret with a line break', 'plots-1.apps.googleusercontent.com', 'client-secret-marrow\n'],
])('it takes no client with %s', async (_title, clientID, clientSecret) => {
  const ctx = await setupTest();
  const set = await ctx.set(clientID, clientSecret);

  expect(set.kind).toBe('invalid');
});

test('it takes a new secret for the client that an account uses, and sends it from then on', async () => {
  const ctx = await setupTest();

  await ctx.set('plots-1.apps.googleusercontent.com');

  const accountID = await ctx.connect(ctx.robin);
  const set = await ctx.set('plots-1.apps.googleusercontent.com', 'client-secret-squash');

  await ctx.connect(ctx.robin, { accountID });

  const sent = ctx.google.requests.map((request) =>
    new URLSearchParams(request.body).get('client_secret'),
  );

  expect(set.kind).toBe('done');

  expect([...new Set(sent.filter((secret) => secret !== null))]).toStrictEqual([
    'client-secret-marrow',
    'client-secret-squash',
  ]);
});

test('it takes another client only once no account uses the one that is set', async () => {
  const ctx = await setupTest();

  await ctx.set('plots-1.apps.googleusercontent.com');

  const accountID = await ctx.connect(ctx.robin);
  const refused = await ctx.set('plots-2.apps.googleusercontent.com');

  await ctx.act('google.forget-account', { accountID });
  await ctx.settle();

  const set = await ctx.set('plots-2.apps.googleusercontent.com');

  expect({ refused, set }).toMatchObject({
    refused: {
      kind: 'refused',
      refusal: { kind: 'client-in-use', by: 'account' },
      sentence: 'A Google account uses this client. Forget every account first.',
    },
    set: { kind: 'done', value: { clientID: 'plots-2.apps.googleusercontent.com' } },
  });
});
