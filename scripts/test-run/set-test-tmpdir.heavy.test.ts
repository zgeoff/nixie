import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readMemoryTmpdir } from './read-memory-tmpdir.ts';

// A fresh process reads the host's own mounts, so each case runs only on a host whose /dev/shm
// matches it.
const hasMemoryTmpdir = readMemoryTmpdir() !== null;

async function setupTest() {
  const original = await mkdtemp('/var/tmp/nixie-tmpdir-');

  onTestFinished(() => rm(original, { recursive: true, force: true }));

  const probe = join(original, 'harbour.test.ts');

  await Bun.write(
    probe,
    "import { test } from 'bun:test';\nimport { tmpdir } from 'node:os';\n\ntest('it reports', () => { console.log('tmpdir=' + tmpdir()); });\n",
  );

  return {
    original,

    // Runs a test file from the repo root, so the root bunfig.toml loads the preload.
    runProbe: async () => {
      const child = Bun.spawn([process.execPath, 'test', probe], {
        cwd: join(import.meta.dir, '../..'),
        env: { ...process.env, TMPDIR: original },
        stdout: 'pipe',
        stderr: 'ignore',
      });

      const [exitCode, stdout] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
      ]);

      return { exitCode, stdout };
    },
  };
}

test.skipIf(!hasMemoryTmpdir)(
  'it puts the temp folder of a test run on /dev/shm when that is an executable tmpfs with room',
  async () => {
    const ctx = await setupTest();
    const result = await ctx.runProbe();

    expect(result).toStrictEqual({
      exitCode: 0,
      stdout: expect.stringContaining('tmpdir=/dev/shm\n'),
    });
  },
);

test.skipIf(hasMemoryTmpdir)(
  'it keeps the temp folder of a test run where TMPDIR points when /dev/shm is unsuitable',
  async () => {
    const ctx = await setupTest();
    const result = await ctx.runProbe();

    expect(result).toStrictEqual({
      exitCode: 0,
      stdout: expect.stringContaining(`tmpdir=${ctx.original}\n`),
    });
  },
);
