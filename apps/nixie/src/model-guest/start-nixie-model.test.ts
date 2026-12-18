import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProviderProfile } from '@heynixie/model-provider';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { SandboxAdapter } from '@heynixie/sandbox';
import { systemClock } from '@zgeoff/std';
import { readModelGuest } from '../test-utils/read-model-guest.ts';
import { setupProcessSandboxes } from '../test-utils/setup-process-sandboxes.ts';
import { startNixieModel } from './start-nixie-model.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-model-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const socketPath = join(folder, 'broker.sock');

  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://models.example.test/anthropic',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

  const api = buildScriptedFetch([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Sow the peas in March.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const guestScript = await readModelGuest();

  return {
    profile,
    sandboxes: setupProcessSandboxes(() => ({ path: socketPath })),
    startNixieModel: (sandboxes: SandboxAdapter) =>
      startNixieModel({
        profile,
        contextWindow: 200_000,
        readSecret: () => Promise.resolve('orchard-secret-key'),
        send: api.send,
        socketPath,
        sandboxes,
        image: `guest@sha256:${'a'.repeat(64)}`,
        guestScript,
        clock: systemClock,
        onFailure: (failure) => {
          throw new Error(`a model sandbox failed: ${JSON.stringify(failure)}`);
        },
      }),

    // whether a client can still reach the broker's socket
    probeBroker: async () => {
      const [reached] = await Promise.allSettled([
        fetch('http://broker/v1/messages', { unix: socketPath }),
      ]);

      return reached.status === 'fulfilled';
    },
  };
}

test('it closes the broker when it stops, even when a sandbox fails to go', async () => {
  const ctx = await setupTest();

  const running = await ctx.startNixieModel({
    ...ctx.sandboxes,
    create: async (spec) => {
      const sandbox = await ctx.sandboxes.create(spec);

      return {
        ...sandbox,
        destroy: () => Promise.reject(new Error('the test runtime lost the sandbox')),
      };
    },
  });

  onTestFinished(async () => {
    // The stop rejects on the broken sandbox, as the test asserts below.
    await Promise.allSettled([running.stop()]);
  });

  const events = await Array.fromAsync(
    running.model
      .makeProvider(ctx.profile, () => Promise.resolve(new Response('')))
      .stream(
        {
          cacheKey: 'conversation',
          system: 'You help with the garden.',
          tools: [],
          messages: [{ role: 'user', text: 'When should I sow the peas?' }],
        },
        new AbortController().signal,
      ),
  );

  const before = await ctx.probeBroker();
  const stopped = await running.stop().catch(String);
  const after = await ctx.probeBroker();

  expect({ last: events.at(-1)?.kind, before, stopped, after }).toStrictEqual({
    last: 'answer',
    before: true,
    stopped: 'Error: the test runtime lost the sandbox',
    after: false,
  });
});
