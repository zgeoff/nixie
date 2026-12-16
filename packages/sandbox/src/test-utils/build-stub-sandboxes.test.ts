import { expect, test } from 'bun:test';
import { buildStubSandboxes } from './build-stub-sandboxes.ts';

function setupTest() {
  return buildStubSandboxes({
    destroy: () => Promise.reject(new Error('the runtime refused the destroy')),
  });
}

test('it records each call, and answers a step the test left out at once', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'test',
    owner: 'tester',
    limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
    toolRoute: false,
  });

  const exit = await sandbox.exec({ argv: ['true'] });

  expect({ exit, calls: ctx.calls }).toStrictEqual({
    exit: {
      code: 0,
      signal: null,
      stdout: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
      stderr: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
      durationMs: 0,
    },
    calls: ['create stub-1', 'created stub-1', 'exec stub-1 true'],
  });
});

test('it runs the step the test gave, such as a destroy that fails', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'test',
    owner: 'tester',
    limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
    toolRoute: false,
  });

  await expect(sandbox.destroy()).rejects.toThrow('the runtime refused the destroy');
});
