import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CODE_RUN_OWNER } from '@heynixie/code';
import type { ToolTargetResolver } from '@heynixie/sandbox';
import { startImpSandboxes } from '@heynixie/sandbox-imp';
import { startFakeImp } from '@heynixie/sandbox-imp/test-utils';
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
    readGuestScript: () => Promise.resolve(new Uint8Array(8)),
  };

  const start = async (settings: NixieModelSettings) => {
    const running = await startModelFromSettings(
      settings,
      join(folder, 'nixie.db'),
      () => {},
      ports,
    );

    onTestFinished(() => running.stop());

    return running;
  };

  return {
    imp,
    start,
    leaveSandbox: (owner: string) =>
      openSandboxes(() => ({ path: join(folder, 'tools.sock') })).create({
        image: 'nixie-code',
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

test('it pins the model and code images in impd, and removes the code sandboxes a stopped host left', async () => {
  const ctx = await setupTest();

  await ctx.leaveSandbox(CODE_RUN_OWNER);

  const kept = await ctx.leaveSandbox('orchard');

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

  expect({
    adds: ctx.imp.imageAdds.map((image) => [image.name, image.ref]),
    names: await ctx.readImpNames(),
    code: running.code?.image,
  }).toStrictEqual({
    adds: [
      ['nixie-model-guest', `guest@sha256:${'a'.repeat(64)}`],
      ['nixie-code', `code@sha256:${'b'.repeat(64)}`],
    ],
    names: [kept.id],
    code: 'nixie-code',
  });
});

test('it runs no code without a code image, and adds only the model image', async () => {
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

  expect({
    adds: ctx.imp.imageAdds.map((image) => image.name),
    code: running.code,
  }).toStrictEqual({ adds: ['nixie-model-guest'], code: null });
});
