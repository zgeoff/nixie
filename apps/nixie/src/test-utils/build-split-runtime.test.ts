import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { startProcessSandboxes } from '@heynixie/sandbox/test-utils';
import { buildSplitRuntime } from './build-split-runtime.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'split-runtime-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const asked: string[] = [];
  const containers = startProcessSandboxes(join(folder, 'containers'));

  // Each notes its own name with the image it was asked for.
  const buildRecorded = (name: string): SandboxRuntime => ({
    ...containers,
    create: (id, spec) => {
      asked.push(`${name} creates ${spec.image}`);

      return Promise.reject(new Error(`no container for ${id}`));
    },
    takeImage: (image) => {
      asked.push(`${name} takes ${image}`);

      return Promise.resolve();
    },
  });

  const runtime = buildSplitRuntime({
    processes: startProcessSandboxes(join(folder, 'processes')),
    code: { runtime: buildRecorded('code'), ref: 'code:local' },
    render: { runtime: buildRecorded('render'), ref: 'draw:local' },
    computer: { runtime: buildRecorded('computer'), ref: 'computer:local' },
    images: {
      model: { name: 'nixie-model-guest', ref: 'guest:listed' },
      code: { name: 'nixie-code', ref: 'code:listed' },
      render: { name: 'nixie-render', ref: 'draw:listed' },
      computer: { name: 'nixie-computer', ref: 'computer:listed' },
    },
  });

  return { asked, runtime };
}

test.each([
  ['nixie-code', 'code creates code:local'],
  ['nixie-render', 'render creates draw:local'],
  ['nixie-computer', 'computer creates computer:local'],
])('it makes a sandbox of %s on the runtime of its image', async (image, asked) => {
  const ctx = await setupTest();

  const made = ctx.runtime.create(
    'pear',
    { image, limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 }, network: 'none' },
    null,
  );

  await expect(made).rejects.toThrow('no container for pear');

  expect(ctx.asked).toStrictEqual([asked]);
});

test.each([
  ['nixie-code', ['code takes code:local']],
  ['nixie-render', ['render takes draw:local']],
  ['nixie-computer', ['computer takes computer:local']],
  ['nixie-model-guest', []],
])('it takes the image %s only where its sandboxes run', async (image, asked) => {
  const ctx = await setupTest();

  await ctx.runtime.takeImage(image, new AbortController().signal);

  expect(ctx.asked).toStrictEqual(asked);
});
