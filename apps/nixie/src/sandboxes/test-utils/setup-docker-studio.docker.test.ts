import { expect, test } from 'bun:test';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { setupDockerStudio } from './setup-docker-studio.ts';

test('it wakes a container with its files, and carries them over when its limits change', async () => {
  const ctx = await setupDockerStudio();
  const box = await ctx.first.desktop.open('main');

  await ctx.runText(box, 'printf "signed in" > /tmp/profile');
  await box.close();

  const same = await ctx.restart();
  const woken = await same.desktop.open('main');
  const profile = await ctx.runText(woken, 'cat /tmp/profile');

  await woken.close();

  ctx.settings.memoryMiB = 192;

  const changed = await ctx.restart();
  const replaced = await changed.desktop.open('main');
  const carried = await ctx.runText(replaced, 'cat /tmp/profile');
  const limit = await ctx.runText(replaced, 'cat /sys/fs/cgroup/memory.max');

  await replaced.close();

  expect({ profile, carried, limit, made: ctx.made.size }).toStrictEqual({
    profile: 'signed in',
    carried: 'signed in',
    limit: String(192 * 1024 * 1024),
    made: 2,
  });
});

test('it removes the container of a one-off sandbox when it closes', async () => {
  const ctx = await setupDockerStudio();
  const box = await ctx.first.runs.open();
  const words = await ctx.runText(box, 'echo hello');

  await box.close();

  const [id = ''] = ctx.made;

  const left = await ctx.docker.open(
    id,
    { image: TEST_IMAGE, limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 }, network: 'none' },
    null,
  );

  expect({ words, left }).toStrictEqual({ words: 'hello', left: null });
});
