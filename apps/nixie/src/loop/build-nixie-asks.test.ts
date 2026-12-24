import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildNixieAsks } from './build-nixie-asks.ts';

async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const ready = {
    kind: 'ready',
    provider: 'orchard',
    choice: { provider: 'orchard', model: 'pear-1', effort: 'low' },
    profile: {
      api: 'anthropic-messages',
      model: 'pear-1',
      baseURL: 'https://orchard.test',
      credential: { kind: 'api_key' },
      effort: 'low',
      cacheLifetime: 'short',
    },
    isPriced: true,
    model: 'pear-1',
    contextWindow: 100_000,
    reaches: [{ origin: 'https://orchard.test' }],
    send: () => Promise.reject(new Error('the test sends nothing')),
  } as const;

  const waiting = {
    kind: 'waiting',
    provider: 'orchard',
    reason: 'not-connected',
    text: 'The orchard is not connected.',
  } as const;

  return {
    ready,
    waiting,

    // Reads the model of a question that a feature asks for a role of its own.
    read: (small: typeof ready | typeof waiting | null, isHostReady = true) => {
      const asks = buildNixieAsks({
        readModel: (_wired, asked) => {
          const isSmall = 'role' in asked && asked.role === 'small';

          return isSmall ? Promise.resolve(small) : Promise.resolve(null);
        },
        readSandboxHost: () => ({ isReady: isHostReady, lastAnswerAtMs: null, reason: null }),
      });

      return testHost.host.readPorts((wired) => asks.readModel(wired, 'garden', 'bed-line'));
    },
  };
}

test('it asks the model that the user picked for small requests, whatever the role', async () => {
  const ctx = await setupTest();
  const read = await ctx.read(ctx.ready);

  expect(read).toStrictEqual(ctx.ready);
});

test('it has no model while the one for small requests is off, waits, or has no sandbox host', async () => {
  const ctx = await setupTest();
  const off = await ctx.read(null);
  const waits = await ctx.read(ctx.waiting);
  const noHost = await ctx.read(ctx.ready, false);

  expect([off, waits, noHost]).toStrictEqual([null, null, null]);
});
