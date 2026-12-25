import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startProcessSandboxes } from '@heynixie/sandbox/test-utils';
import { buildSplitRuntime } from './build-split-runtime.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'split-runtime-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const asked: string[] = [];
  const containers = startProcessSandboxes(join(folder, 'containers'));

  const runtime = buildSplitRuntime({
    processes: startProcessSandboxes(join(folder, 'processes')),
    containers: {
      ...containers,
      create: (id, spec) => {
        asked.push(`create ${spec.image}`);

        return Promise.reject(new Error(`no container for ${id}`));
      },
      takeImage: (image) => {
        asked.push(`take ${image}`);

        return Promise.resolve();
      },
    },
    images: {
      model: { name: 'nixie-model-guest', ref: 'guest:local' },
      code: { name: 'nixie-code', ref: 'code:local' },
      render: { name: 'nixie-render', ref: 'draw:local' },
    },
  });

  return { asked, runtime };
}

test.each([
  ['nixie-code', 'code:local'],
  ['nixie-render', 'draw:local'],
])('it makes a sandbox of %s in a container of %s', async (image, ref) => {
  const ctx = await setupTest();

  const made = ctx.runtime.create(
    'pear',
    { image, limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 }, network: 'none' },
    null,
  );

  await expect(made).rejects.toThrow('no container for pear');

  expect(ctx.asked).toStrictEqual([`create ${ref}`]);
});

test.each([
  ['nixie-code', ['take code:local']],
  ['nixie-render', ['take draw:local']],
  ['nixie-model-guest', []],
])('it takes the image %s only where its sandboxes run', async (image, asked) => {
  const ctx = await setupTest();

  await ctx.runtime.takeImage(image, new AbortController().signal);

  expect(ctx.asked).toStrictEqual(asked);
});
