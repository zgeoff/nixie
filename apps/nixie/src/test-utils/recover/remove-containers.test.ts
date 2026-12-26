import { expect, test } from 'bun:test';
import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { removeContainers } from './remove-containers.ts';

function setupTest() {
  const dockerPath = join(createTempDir('stub-docker').path, 'docker');

  return {
    dockerPath,
    writeDocker: async (script: string) => {
      await writeFile(dockerPath, `#!/bin/sh\n${script}\n`);
      await chmod(dockerPath, 0o755);
    },
  };
}

test.each([
  { outcome: 'is removed', script: 'exit 0' },
  {
    outcome: 'is already gone',
    script: 'echo "Error response from daemon: No such container: $3" >&2; exit 1',
  },
  {
    outcome: 'is already going',
    script: 'echo "removal of container $3 is already in progress" >&2; exit 1',
  },
])('it resolves when the container $outcome', async (row) => {
  const ctx = setupTest();

  await ctx.writeDocker(row.script);

  const [removed] = await Promise.allSettled([removeContainers(['ferns'], ctx.dockerPath)]);

  expect(removed.status).toBe('fulfilled');
});

test.each([['the daemon is down'], ['a daemon upgrade is already in progress']])(
  'it names each container that Docker keeps when %s',
  async (reason) => {
    const ctx = setupTest();

    await ctx.writeDocker(`echo "${reason}" >&2; exit 1`);

    const [removed] = await Promise.allSettled([removeContainers(['ferns'], ctx.dockerPath)]);

    expect(removed).toMatchObject({
      status: 'rejected',
      reason: { message: expect.stringContaining(`docker rm left ferns: ${reason}`) },
    });
  },
);

test('it gives up on a Docker that never answers', async () => {
  const ctx = setupTest();

  await ctx.writeDocker('sleep 60');

  const [removed] = await Promise.allSettled([removeContainers(['ferns'], ctx.dockerPath, 100)]);

  expect(removed).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('rm --force ferns did not exit in 100 ms') },
  });
});
