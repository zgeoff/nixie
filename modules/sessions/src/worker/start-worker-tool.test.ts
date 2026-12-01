import { expect, test } from 'bun:test';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { modelsConfigSchema } from '@heynixie/models';
import type { SecretSpec } from '@heynixie/sandbox';
import { createFakeClock } from '@zgeoff/testing/clock';
import { startTestSessionHost } from '../test-utils/start-test-session-host';
import { startWorkerTool } from './start-worker-tool';

async function setupTest() {
  const host = await startTestSessionHost({ clock: createFakeClock({ startMs: 1_000_000 }) });

  const added: SecretSpec[] = [];

  const sandboxes: typeof host.sandboxes = {
    ...host.sandboxes,
    addSecret: (secret) => {
      added.push(secret);

      return host.sandboxes.addSecret(secret);
    },
  };

  const models = modelsConfigSchema.parse({
    profiles: {
      'chat-direct': {
        harness: 'agent-sdk',
        base_url: 'https://models.example.test',
        credential: 'stored:work-key',
        auth_header: 'x-api-key',
        model: 'claude-test-1',
        effort: 'low',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
  });

  return {
    added,
    startTool: async () => {
      const worker = await startWorkerTool({
        models,
        credentials: await createTestCredentials({}),
        sandboxes,
        images: { conversation: 'nixie-conversation-0123456789ab' },
        log: host.context.log,
        definitions: host.context.definitions,
        clock: createFakeClock({ startMs: 1_000_000 }),
        logger: () => {},
        readTools: () => null,
      });

      host.defer(() => worker.stop());

      return worker;
    },
  };
}

test('it starts for a stored key that no one has added yet, and grants nothing', async () => {
  const ctx = await setupTest();

  await ctx.startTool();

  expect(ctx.added).toStrictEqual([]);
});
