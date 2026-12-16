import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProviderProfile } from '@heynixie/model-provider';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { TEST_IMAGE, setupTestSandboxes } from '@heynixie/sandbox/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { installNixie } from '../install-nixie.ts';
import { writeReleaseBundle } from '../release/write-release-bundle.ts';
import { startNixie } from '../start-nixie.ts';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { startNixieModel } from './start-nixie-model.ts';

async function setupTest(options: { readonly isDestroyBroken?: boolean } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-model-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };
  const socketPath = join(folder, 'broker.sock');
  const keyPath = join(folder, 'model-key');

  await writeFile(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
  await writeFile(keyPath, 'orchard-secret-key\n');

  const installed = installNixie(config);

  invariant(installed.kind === 'installed', 'the store did not install');

  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://models.example.test/anthropic',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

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
  ]);

  const running = await startNixieModel({
    profile,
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
    contextWindow: 200_000,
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

  // Whether a client can still reach the broker's socket.
  const probeBroker = async () => {
    const reached = await fetch('http://broker/v1/messages', { unix: socketPath })
      .then(() => true)
      .catch(() => false);

    return reached;
  };

  return { config, api, running, failures, probeBroker };
}

test("it answers the owner through a model guest in a sandbox, and only the broker adds the provider's key", async () => {
  const ctx = await setupTest();
  const started = await startNixie(ctx.config, { model: ctx.running.model });

  invariant(started.kind === 'running', 'the host did not start');
  onTestFinished(() => started.stop());

  const owner = started.actors().find((actor) => actor.role === 'owner');

  invariant(owner, 'no owner actor');

  const client = started.client(owner);

  await client.call('conversation.post', { text: 'When should I sow the peas?' });

  const readTexts = async () => {
    const read = await client.call('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  await waitFor(
    async () => {
      const texts = await readTexts();

      expect(texts).toHaveLength(2);
    },
    { timeoutMs: 45_000 },
  );

  const texts = await readTexts();

  expect({
    texts,
    requests: ctx.api.requests.map((request) => ({
      url: request.url,
      key: request.headers['x-api-key'],
      asksAboutPeas: request.body.includes('When should I sow the peas?'),
    })),
  }).toStrictEqual({
    texts: ['When should I sow the peas?', 'Sow the peas in March.'],
    requests: [
      {
        url: 'https://models.example.test/anthropic/v1/messages?beta=true',
        key: 'orchard-secret-key',
        asksAboutPeas: true,
      },
    ],
  });
}, 60_000);

test('it closes the broker when it stops, even when a sandbox fails to go', async () => {
  const ctx = await setupTest({ isDestroyBroken: true });
  const started = await startNixie(ctx.config, { model: ctx.running.model });

  invariant(started.kind === 'running', 'the host did not start');
  onTestFinished(() => started.stop());

  const owner = started.actors().find((actor) => actor.role === 'owner');

  invariant(owner, 'no owner actor');

  const client = started.client(owner);

  await client.call('conversation.post', { text: 'When should I sow the peas?' });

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
}, 60_000);
