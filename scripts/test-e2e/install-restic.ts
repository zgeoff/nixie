import { appendFileSync, readFileSync } from 'node:fs';
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';
import { findPinnedBinary } from '../lib/find-pinned-binary.ts';

// Downloads the restic that the backup image holds, which the backup tests run, and names it for the job's later steps.
async function runCLI(): Promise<void> {
  const githubEnv = process.env['GITHUB_ENV'];
  const runnerTemp = process.env['RUNNER_TEMP'];

  if (githubEnv === undefined || runnerTemp === undefined) {
    console.error(
      'install-restic.ts runs only on a GitHub runner; elsewhere, set NIXIE_RESTIC_BINARY to a restic of yours',
    );

    process.exitCode = 2;

    return;
  }

  const pinned = findPinnedBinary(readFileSync('apps/backup-job/binaries.txt', 'utf8'), 'restic');

  if (pinned === null) {
    throw new Error('apps/backup-job/binaries.txt pins no restic');
  }

  const url = pinned.url;
  const packed = join(runnerTemp, 'restic.bz2');
  const binary = join(runnerTemp, 'restic');

  await $`curl -fsSL --retry 3 -o ${packed} ${url}`;

  const bytes = await Bun.file(packed).bytes();

  const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

  if (sha256 !== pinned.sha256) {
    throw new Error(`${url} has the SHA-256 ${sha256}, not the pinned one`);
  }

  await $`bunzip2 ${packed}`;
  await chmod(binary, 0o755);

  appendFileSync(githubEnv, `NIXIE_RESTIC_BINARY=${binary}\n`);
}

if (import.meta.main) {
  await runCLI();
}
