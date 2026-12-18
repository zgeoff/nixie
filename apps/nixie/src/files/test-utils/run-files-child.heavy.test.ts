import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-files-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const spawn = (holdAt: string) => {
    const child = Bun.spawn(['bun', join(import.meta.dir, 'run-files-child.ts'), folder, holdAt], {
      stdout: 'pipe',
      stderr: 'inherit',
    });

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  return {
    killAt: async (moment: string) => {
      const child = spawn(moment);

      const read = await child.stdout.pipeThrough(new TextDecoderStream()).getReader().read();

      child.kill('SIGKILL');

      await child.exited;

      if (read.value?.trim() !== `at ${moment}`) {
        throw new Error(`nixie never reached ${moment}: ${read.value ?? 'it printed nothing'}`);
      }
    },
    runToEnd: async () => {
      const printed = await new Response(spawn('').stdout).text();

      const left: unknown = JSON.parse(printed);

      return left;
    },
  };
}

test.each([
  ['before-put', { left: 0, opened: [] }],
  ['after-put', { left: 0, opened: [] }],
  ['staged', { left: 0, opened: [] }],
  ['kept', { left: 1, opened: ['read'] }],
  ['before-remove', { left: 0, opened: [] }],
  ['after-remove', { left: 0, opened: [] }],
])('it keeps a whole file or none when nixie is killed at %s', async (moment, expected) => {
  const ctx = setupTest();

  await ctx.killAt(moment);

  const left = await ctx.runToEnd();

  expect(left).toStrictEqual(expected);
});
