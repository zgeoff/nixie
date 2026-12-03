import { expect, test } from 'bun:test';
import { googleScopes, startGoogleConnections } from '@heynixie/connections/test-utils';
import { makeResolveCreateInput } from './make-resolve-create-input';

async function setupTest() {
  const ctx = await startGoogleConnections();

  ctx.google.accounts.set('code-work', {
    sub: 'sub-work',
    email: 'work@example.test',
    scopes: googleScopes,
    hasRefreshToken: true,
  });

  const reads: (string | undefined)[] = [];

  const access = {
    readLiveContexts: (wanted?: string) => {
      reads.push(wanted);

      return ctx.connections.readLiveContexts(wanted);
    },
    readPolledConnections: () => Promise.resolve([]),
    probeLive: () => Promise.resolve(true),
  };

  const resolve = makeResolveCreateInput({ access });

  return {
    ...ctx,
    reads,
    resolve: (input: Record<string, string | string[]>, pinned?: readonly string[]) =>
      resolve(input, {
        ...(pinned === undefined ? {} : { pinned }),
        run: {
          runID: 'run-1',
          thread: 'conversation',
          logThread: 'conversation',
          tools: [],
          model: { model: 'model-a', profile: 'chat-direct' },
        },
      }),
  };
}

test('it drops the connection own address from the guests', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');

  const [work] = await ctx.connections.list();

  const outcome = await ctx.resolve({
    connection: work?.connection ?? '',
    guests: ['Work@example.test', 'Sam@example.org'],
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    input: { connection: work?.connection ?? '', guests: ['sam@example.org'] },
  });
});

test('it reads no account for a connection outside the pins, even when the guests name its own address', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-club');

  const [work, club] = await ctx.connections.list();

  const outcome = await ctx.resolve(
    { connection: club?.connection ?? '', guests: ['club@example.test'] },
    [work?.connection ?? ''],
  );

  expect([outcome, ctx.reads]).toStrictEqual([
    {
      status: 'ok',
      input: { connection: club?.connection ?? '', guests: ['club@example.test'] },
    },
    [],
  ]);
});
