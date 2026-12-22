import { expect, test } from 'bun:test';
import type { SandboxSpec } from '@heynixie/sandbox';
import type { ImpSandboxes } from '@heynixie/sandbox-imp';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { buildHostSandboxes } from './build-host-sandboxes.ts';

function setupTest() {
  const created: string[] = [];
  const removed: string[] = [];
  const stub = buildStubSandboxes().adapter;

  // A runtime that other hosts share, which keeps each label it is asked to create or remove.
  const shared: ImpSandboxes = {
    addImage: () => Promise.resolve(),
    checkRuntime: () => Promise.resolve({ isReady: true, reason: null }),
    create: (spec: SandboxSpec) => {
      created.push(spec.owner);

      return stub.create(spec);
    },
    removeOwned: (owner) => {
      removed.push(owner);

      return Promise.resolve(1);
    },
  };

  return { created, removed, host: buildHostSandboxes(shared, ['model-guest', 'code-run']) };
}

test("it removes only its own installation's model guests and code runs when it claims", async () => {
  const ctx = setupTest();

  const count = await ctx.host.claim('5d3f2a10-8c4b-4e71-9a2d-6b0e1f7c3a58');

  expect({ count, removed: ctx.removed }).toStrictEqual({
    count: 2,
    removed: [
      'model-guest-5d3f2a10-8c4b-4e71-9a2d-6b0e1f7c3a58',
      'code-run-5d3f2a10-8c4b-4e71-9a2d-6b0e1f7c3a58',
    ],
  });
});

test('it holds each create until the claim, then labels the sandbox with the installation', async () => {
  const ctx = setupTest();

  const creating = ctx.host.sandboxes.create({
    image: 'nixie-code',
    owner: 'code-run',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  const beforeClaim = [...ctx.created];

  await ctx.host.claim('5d3f2a10-8c4b-4e71-9a2d-6b0e1f7c3a58');

  await creating;

  expect({ beforeClaim, created: ctx.created }).toStrictEqual({
    beforeClaim: [],
    created: ['code-run-5d3f2a10-8c4b-4e71-9a2d-6b0e1f7c3a58'],
  });
});

test('it refuses a create of a host that stops before it claims, and removes nothing', async () => {
  const ctx = setupTest();

  const creating = ctx.host.sandboxes.create({
    image: 'nixie-model-guest',
    owner: 'model-guest',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: true,
  });

  ctx.host.close();

  await expect(creating).rejects.toThrow('nixie stopped before it held the store');

  expect({ created: ctx.created, removed: ctx.removed }).toStrictEqual({
    created: [],
    removed: [],
  });
});
