import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { TEST_IMAGE, setupTestSandboxes } from '@heynixie/sandbox-docker/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { writeReleaseBundle } from '../release/write-release-bundle.ts';
import { installNixieHost } from '../start/install-nixie-host.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { startNixieModel } from './start-nixie-model.ts';

async function setupTest(options: { readonly isDestroyBroken?: boolean } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-model-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const config = {
    dataPath: join(folder, 'nixie.db'),
    rootKeyPath: join(folder, 'root.key'),
    zone: 'UTC',
  };

  const deps = {
    clock: systemClock,
    ids: systemIDs,
    onCommitHookError: (error: unknown) => {
      throw error;
    },
  };

  const socketPath = join(folder, 'broker.sock');
  const keyPath = join(folder, 'model-key');

  await writeFile(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
  await writeFile(keyPath, 'orchard-secret-key\n');

  const installed = await installNixieHost(config, deps);

  invariant(installed.kind === 'installed', 'the store did not install');

  const sandboxes = await setupTestSandboxes(() => ({ path: socketPath }));

  // the guest the image ships, built by the release build itself
  const bundleDir = await mkdtemp(join(tmpdir(), 'nixie-guest-'));

  onTestFinished(() => rm(bundleDir, { recursive: true, force: true }));

  await writeReleaseBundle(bundleDir);

  const guestBytes = await Bun.file(join(bundleDir, 'model-guest.js')).arrayBuffer();

  const failures: ModelSandboxFailure[] = [];

  onTestFinished(() => {
    expect(failures).toStrictEqual([]);
  });

  const api = buildScriptedFetch([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Sow the peas in March.' }],
      stopReason: 'end_turn',
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Plant the onions in April.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const running = await startNixieModel({
    profile: {
      api: 'anthropic-messages',
      model: 'claude-haiku-5-5',
      baseURL: 'https://models.example.test/anthropic',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
    readSecret: async () => {
      const text = await Bun.file(keyPath).text();

      return text.trimEnd();
    },
    send: api.send,
    socketPath,
    sandboxes: {
      ...sandboxes.adapter,
      create: async (spec) => {
        const sandbox = await sandboxes.adapter.create(spec);

        onTestFinished(() => sandbox.destroy());

        return options.isDestroyBroken === true
          ? {
              ...sandbox,
              destroy: () => Promise.reject(new Error('the test runtime lost the sandbox')),
            }
          : sandbox;
      },
    },
    image: TEST_IMAGE,
    guestScript: new Uint8Array(guestBytes),
    clock: systemClock,
    onFailure: (failure) => {
      failures.push(failure);
    },
  });

  onTestFinished(async () => {
    try {
      await running.stop();
    } catch {
      // a test that breaks a sandbox's destroy has already seen this stop fail
    }
  });

  const started = await startNixieHost(config, { ...deps, model: running.model });

  invariant(started.kind === 'started', `start refused: ${JSON.stringify(started)}`);
  onTestFinished(() => started.nixie.stop());

  const you = started.nixie.you;

  return {
    api,
    running,
    post: (text: string) => you.act('conversation.post', { text }),
    chooseConversationModel: async (model: string) => {
      const profile = await you.act('models.set-profile', {
        profileID: 'chosen',
        model,
        effort: 'low',
        contextWindow: 200_000,
        prices: null,
      });

      invariant(profile.kind === 'done', `the profile write ended ${profile.kind}`);

      return you.act('models.set-roles', { conversation: 'chosen' });
    },
    readTexts: async () => {
      const read = await you.act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value.map((message) => (message.state === 'present' ? message.text : null));
    },

    // Whether a client can still reach the broker's socket.
    probeBroker: async () => {
      const reached = await fetch('http://broker/v1/messages', { unix: socketPath })
        .then(() => true)
        .catch(() => false);

      return reached;
    },
  };
}

test("it answers through a model guest on the role's profile, and only the broker adds the provider's key", async () => {
  const ctx = await setupTest();

  await ctx.post('When should I sow the peas?');

  await waitFor(
    async () => {
      const texts = await ctx.readTexts();

      expect(texts).toHaveLength(2);
    },
    { timeoutMs: 45_000 },
  );

  const chosen = await ctx.chooseConversationModel('claude-sonnet-5-5');

  invariant(chosen.kind === 'done', `the role choice ended ${chosen.kind}`);

  await ctx.post('And the onions?');

  await waitFor(
    async () => {
      const texts = await ctx.readTexts();

      expect(texts).toHaveLength(4);
    },
    { timeoutMs: 45_000 },
  );

  const texts = await ctx.readTexts();

  expect({
    texts,
    requests: ctx.api.requests.map((request) => ({
      url: request.url,
      key: request.headers['x-api-key'],
      model: z.object({ model: z.string() }).parse(JSON.parse(request.body)).model,
    })),
  }).toStrictEqual({
    texts: [
      'When should I sow the peas?',
      'Sow the peas in March.',
      'And the onions?',
      'Plant the onions in April.',
    ],
    requests: [
      {
        url: 'https://models.example.test/anthropic/v1/messages?beta=true',
        key: 'orchard-secret-key',
        model: 'claude-haiku-5-5',
      },
      {
        url: 'https://models.example.test/anthropic/v1/messages?beta=true',
        key: 'orchard-secret-key',
        model: 'claude-sonnet-5-5',
      },
    ],
  });
});

test('it closes the broker when it stops, even when a sandbox fails to go', async () => {
  const ctx = await setupTest({ isDestroyBroken: true });

  await ctx.post('When should I sow the peas?');

  await waitFor(
    () => {
      expect(ctx.api.requests).toHaveLength(1);
    },
    { timeoutMs: 45_000 },
  );

  const before = await ctx.probeBroker();
  const stopped = await ctx.running.stop().catch(String);
  const after = await ctx.probeBroker();

  expect({ before, stopped, after }).toStrictEqual({
    before: true,
    stopped: 'Error: the test runtime lost the sandbox',
    after: false,
  });
});
