import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMemoryKills } from './read-memory-kills.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'memory-kills-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const events = join(folder, 'memory.events');
  const vmstat = join(folder, 'vmstat');

  return { events, vmstat, paths: [events, vmstat] };
}

test('it reads the count of the group before that of the machine', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.events, 'low 0\nmax 12\noom 3\noom_kill 2\n');
  await writeFile(ctx.vmstat, 'pgfault 9\noom_kill 40\n');

  const kills = await readMemoryKills(ctx.paths);

  expect(kills).toBe(2);
});

test('it reads the count of the machine when the group has none', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.vmstat, 'pgfault 9\noom_kill 4\nthp_swpout 0\n');

  const kills = await readMemoryKills(ctx.paths);

  expect(kills).toBe(4);
});

test('it counts none when no file has the count', async () => {
  const ctx = await setupTest();
  const kills = await readMemoryKills(ctx.paths);

  expect(kills).toBe(0);
});
