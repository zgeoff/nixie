import { expect, test } from 'bun:test';
import { registerTestCleanup } from '@zgeoff/testing';
import { TEST_IMAGE } from './constants.ts';
import { setupTestRuntime } from './setup-test-runtime.ts';

async function setupTest() {
  const id = crypto.randomUUID();

  // The fixture that owns the runtime must see its container gone when it cleans up.
  registerTestCleanup(async () => {
    const name = `nixie-sandboxes-${id}`;

    const left = await Bun.$`docker container ls -aq --filter name=${name}`.text();

    expect(left).toBe('');
  });

  const docker = await setupTestRuntime();

  return { id, runtime: docker.runtime };
}

test('it removes the container before the fixture that acquired the runtime cleans up', async () => {
  const ctx = await setupTest();

  await ctx.runtime.create(
    ctx.id,
    {
      image: TEST_IMAGE,
      limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
      network: 'none',
    },
    null,
  );
});
