import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COPY_FILES } from './write-store-copy.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-copy-modes-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'store.db');

  return {
    // Copies the store in a child process that starts under the umask given, as a shell sets it.
    copyUnderUmask: async (umask: string) => {
      const child = Bun.spawn(
        [
          'sh',
          '-c',
          `umask ${umask} && exec "$0" "$@"`,
          process.execPath,
          join(import.meta.dir, 'test-utils/run-store-writer.ts'),
          path,
          'copy',
        ],
        { stdout: 'pipe', stderr: 'inherit' },
      );

      onTestFinished(() => {
        child.kill('SIGKILL');
      });

      const exitCode = await child.exited;

      const output = await new Response(child.stdout).text();

      return { exitCode, output };
    },

    // The permission bits of the copy's folder and of each file in it.
    readCopyModes: () => {
      const copy = `${path}.copy`;

      return {
        folder: (statSync(copy).mode & 0o777).toString(8),
        data: (statSync(join(copy, COPY_FILES.data)).mode & 0o777).toString(8),
        apart: (statSync(join(copy, COPY_FILES.apart)).mode & 0o777).toString(8),
      };
    },
  };
}

test('#writeStoreCopy lets only the store user open the copy under a umask that lets others read', async () => {
  const ctx = setupTest();

  const copied = await ctx.copyUnderUmask('022');

  expect({ copied, modes: ctx.readCopyModes() }).toStrictEqual({
    copied: { exitCode: 0, output: 'copied\n' },
    modes: { folder: '700', data: '600', apart: '600' },
  });
});
