import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolTargetResolver } from '@heynixie/sandbox';
import { startImpRuntime, startImpSandboxes } from '@heynixie/sandbox-imp';
import { startFakeImp } from '@heynixie/sandbox-imp/test-utils';
import invariant from 'tiny-invariant';
import type { NixieModelSettings } from './pick-model-settings.ts';
import { startModelFromSettings } from './start-model-from-settings.ts';
import type { ModelHostPorts } from './start-model-from-settings.ts';

async function setupTest() {
  const imp = await startFakeImp();
  const folder = await mkdtemp(join(tmpdir(), 'nixie-model-settings-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const openSandboxes = (toolTarget: ToolTargetResolver) =>
    startImpSandboxes({ port: imp.port, toolTarget, guestToolPort: imp.guestToolPort });

  // the operator's impd, reached through the fake's port, which runs each exec on the host
  const ports: ModelHostPorts = {
    openSandboxes: (toolTarget) => Promise.resolve(openSandboxes(toolTarget)),
    openRuntime: () => startImpRuntime({ port: imp.port, images: [] }),
    readGuestScript: () => Promise.resolve(new Uint8Array(8)),
  };

  const start = async (settings: NixieModelSettings) => {
    const running = await startModelFromSettings(settings, join(folder, 'nixie.db'), {
      onFailure: () => {},
      send: fetch,
      ports,
    });

    onTestFinished(() => running.stop());

    return running;
  };

  return {
    imp,
    start,
    leaveSandbox: (owner: string) =>
      openSandboxes(() => ({ path: join(folder, 'tools.sock') })).create({
        image: 'nixie-model-guest',
        owner,
        limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
        toolRoute: false,
      }),
    readImpNames: async () => {
      const imps = await imp.impd.client.imps.list();

      return imps.map((row) => row.name).toSorted();
    },
  };
}

test("it pins the guest image, removes nothing until it claims its installation, then removes only that installation's leftovers", async () => {
  const ctx = await setupTest();
  const ownGuest = await ctx.leaveSandbox('model-guest-5d3f2a10-8c4b-4e71-9a2d-6b0e1f7c3a58');
  const otherGuest = await ctx.leaveSandbox('model-guest-9e41c7b2-0a6d-4f38-8b15-3c7d2e9f1a64');

  const running = await ctx.start({
    profile: {
      api: 'anthropic-messages',
      model: 'garden-model-1',
      baseURL: 'https://models.example.test',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
    keyPath: '/nonexistent/model-key',
    impdURL: 'http://127.0.0.1:9',
    impdTokenPath: '/nonexistent/impd-token',
    image: `guest@sha256:${'a'.repeat(64)}`,
    codeImage: null,
  });

  const beforeClaim = await ctx.readImpNames();
  const removed = await running.claim('5d3f2a10-8c4b-4e71-9a2d-6b0e1f7c3a58');
  const afterClaim = await ctx.readImpNames();

  expect({
    adds: ctx.imp.imageAdds.map((image) => [image.name, image.ref]),
    bootstrap: running.model.bootstrap?.profile.model,
    beforeClaim,
    removed,
    afterClaim,
  }).toStrictEqual({
    adds: [['nixie-model-guest', `guest@sha256:${'a'.repeat(64)}`]],
    bootstrap: 'garden-model-1',
    beforeClaim: [ownGuest.id, otherGuest.id].toSorted(),
    removed: 1,
    afterClaim: [otherGuest.id],
  });
});

test('it pins the code image when one is set, and adds it again before each sandbox the code runtime makes', async () => {
  const ctx = await setupTest();

  const running = await ctx.start({
    profile: {
      api: 'anthropic-messages',
      model: 'garden-model-1',
      baseURL: 'https://models.example.test',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
    keyPath: '/nonexistent/model-key',
    impdURL: 'http://127.0.0.1:9',
    impdTokenPath: '/nonexistent/impd-token',
    image: `guest@sha256:${'a'.repeat(64)}`,
    codeImage: `code@sha256:${'b'.repeat(64)}`,
  });

  invariant(running.code !== null, 'a code image is set');

  // impd evicts an image that no imp uses
  ctx.imp.images.delete('nixie-code');

  await running.code.runtime.create(
    '7c1e9d42-3b8a-4f06-a5d1-2e8f4b6c9a30',
    { image: 'nixie-code', limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 }, network: 'none' },
    null,
  );

  expect({
    adds: ctx.imp.imageAdds.map((image) => [image.name, image.ref]),
    codeImage: running.code.image,
  }).toStrictEqual({
    adds: [
      ['nixie-model-guest', `guest@sha256:${'a'.repeat(64)}`],
      ['nixie-code', `code@sha256:${'b'.repeat(64)}`],
      ['nixie-code', `code@sha256:${'b'.repeat(64)}`],
    ],
    codeImage: 'nixie-code',
  });
});

test('it hands over no code runner when no code image is set', async () => {
  const ctx = await setupTest();

  const running = await ctx.start({
    profile: {
      api: 'anthropic-messages',
      model: 'garden-model-1',
      baseURL: 'https://models.example.test',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
    keyPath: '/nonexistent/model-key',
    impdURL: 'http://127.0.0.1:9',
    impdTokenPath: '/nonexistent/impd-token',
    image: `guest@sha256:${'a'.repeat(64)}`,
    codeImage: null,
  });

  expect(running.code).toBeNull();
});
