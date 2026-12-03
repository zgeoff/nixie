import { expect, test } from 'bun:test';
import { startGoogleConnections } from '@heynixie/connections/test-utils';
import { readPinnedContexts } from './read-pinned-contexts';

async function setupTest() {
  const ctx = await startGoogleConnections();

  const opened: string[] = [];

  const access = {
    readLiveContexts: async (wanted?: string) => {
      const found = await ctx.connections.readLiveContexts(wanted);

      opened.push(...found.map((entry) => entry.account));

      return found;
    },
  };

  return {
    ...ctx,
    opened,
    read: (pinned: readonly string[] | undefined) => readPinnedContexts(access, pinned),
  };
}

test('it reads every live connection when no pins are set', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');

  const read = await ctx.read(undefined);

  expect(read.map((entry) => entry.account)).toStrictEqual([
    'work@example.test',
    'home@example.test',
  ]);
});

test('it opens only the accounts the pins name', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');

  const [, home] = await ctx.connections.list();
  const read = await ctx.read([home?.connection ?? '']);

  expect([read.map((entry) => entry.account), ctx.opened]).toStrictEqual([
    ['home@example.test'],
    ['home@example.test'],
  ]);
});
