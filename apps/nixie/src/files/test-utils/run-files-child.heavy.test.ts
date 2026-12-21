import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setupTest(storage: string) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-files-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const spawn = (mode: string, holdAt: string) => {
    const child = Bun.spawn(
      ['bun', join(import.meta.dir, 'run-files-child.ts'), folder, storage, mode, holdAt],
      { stdout: 'pipe', stderr: 'inherit' },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  return {
    runToExit: (mode: string) => spawn(mode, '').exited,
    killAt: async (mode: string, moment: string) => {
      const child = spawn(mode, moment);

      const read = await child.stdout.pipeThrough(new TextDecoderStream()).getReader().read();

      child.kill('SIGKILL');

      await child.exited;

      return read.value?.trim() ?? 'nothing';
    },
    runToEnd: async () => {
      const printed = await new Response(spawn('end', '').stdout).text();

      const left: unknown = JSON.parse(printed);

      return left;
    },
  };
}

test.each([
  ['store', 'before-put', { left: 0, opened: [] }],
  ['store', 'after-put', { left: 0, opened: [] }],
  ['store', 'staged', { left: 0, opened: [] }],
  ['store', 'kept', { left: 1, opened: ['read'] }],
  ['folder', 'before-put', { left: 0, opened: [] }],
  ['folder', 'after-put', { left: 0, opened: [] }],
  ['folder', 'staged', { left: 0, opened: [] }],
  ['folder', 'kept', { left: 1, opened: ['read'] }],
])(
  'it keeps a whole file or none in the %s when nixie is killed while it saves, at %s',
  async (storage, moment, expected) => {
    const ctx = setupTest(storage);

    const reached = await ctx.killAt('paint', moment);
    const left = await ctx.runToEnd();

    expect({ reached, left }).toStrictEqual({ reached: `at ${moment}`, left: expected });
  },
);

test.each([
  ['store', 'before-remove'],
  ['store', 'after-remove'],
  ['folder', 'before-remove'],
  ['folder', 'after-remove'],
])(
  'it removes the bytes of a forgotten file from the %s when nixie is killed at %s',
  async (storage, moment) => {
    const ctx = setupTest(storage);

    await ctx.runToExit('forget');

    const reached = await ctx.killAt('end', moment);
    const left = await ctx.runToEnd();

    expect({ reached, left }).toStrictEqual({
      reached: `at ${moment}`,
      left: { left: 0, opened: [] },
    });
  },
);
