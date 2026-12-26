import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createStubBin } from '@zgeoff/testing/bin';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';

function setupTest() {
  const folder = createTempDir('nixie-backup-image').path;

  mkdirSync(join(folder, 'apps', 'backup-job'), { recursive: true });

  writeFileSync(
    join(folder, 'apps', 'backup-job', 'binaries.txt'),
    'restic 0.19.1 https://example.test/restic.bz2 aa11\n',
  );

  const hardened = ['run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL'];
  const image = 'r/nixie-backup@sha256:cc33';

  return {
    // Checks an image whose restic and whose job print these.
    check: (version: string, started: string) => {
      createStubBin(join(folder, 'bin'), 'docker', {
        answers: [
          { args: [...hardened, '--entrypoint', 'restic', image, 'version'], stdout: version },
          { args: [...hardened, image], stdout: started, exitCode: 1 },
        ],
      });

      return run([process.execPath, join(import.meta.dir, 'check-backup-image.ts')], {
        cwd: folder,
        env: { PATH: join(folder, 'bin'), BACKUP: image },
      });
    },
  };
}

test('it passes an image that runs the pinned restic and starts the job', async () => {
  const ctx = setupTest();

  const result = await ctx.check(
    'restic 0.19.1 compiled with go1.25.0 on linux/amd64\n',
    'refused no-setting: set NIXIE_BACKUP_DATA_REPOSITORY\n',
  );

  expect(result).toStrictEqual({
    exitCode: 0,
    stdout: 'restic 0.19.1 compiled with go1.25.0 on linux/amd64\n',
    stderr: '',
  });
});

test.each([
  [
    'runs another restic',
    'restic 0.18.0 compiled with go1.24.0 on linux/amd64\n',
    'refused no-setting: set NIXIE_BACKUP_DATA_REPOSITORY\n',
    '::error::the backup image runs another restic than apps/backup-job/binaries.txt pins\n',
  ],
  [
    'cannot start the job',
    'restic 0.19.1 compiled with go1.25.0 on linux/amd64\n',
    'error: Module not found "/app/main.js"\n',
    '::error::the job in the backup image printed no "refused no-setting: set NIXIE_BACKUP_DATA_REPOSITORY": error: Module not found "/app/main.js"\n',
  ],
])('it fails an image that %s', async (_name, version, started, failure) => {
  const ctx = setupTest();

  const result = await ctx.check(version, started);

  expect({ exitCode: result.exitCode, stdout: result.stdout }).toMatchObject({
    exitCode: 1,
    stdout: expect.stringContaining(failure),
  });
});
