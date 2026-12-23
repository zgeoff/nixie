import { appendFileSync } from 'node:fs';
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';

const VERSION = '0.19.1';

// The checksum of the packed Linux x64 binary, from the release's own SHA256SUMS.
const SHA_256 = 'f415415624dcc452f2a02b8c33641791a8c6d6d3b65bbb3543fcf9a25151585c';

// Downloads the restic that the backup tests run, and names it for the job's later steps.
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

  const url = `https://github.com/restic/restic/releases/download/v${VERSION}/restic_${VERSION}_linux_amd64.bz2`;
  const packed = join(runnerTemp, 'restic.bz2');
  const binary = join(runnerTemp, 'restic');

  await $`curl -fsSL --retry 3 -o ${packed} ${url}`;

  const bytes = await Bun.file(packed).bytes();

  const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

  if (sha256 !== SHA_256) {
    throw new Error(`${url} has the SHA-256 ${sha256}, not the pinned one`);
  }

  await $`bunzip2 ${packed}`;
  await chmod(binary, 0o755);

  appendFileSync(githubEnv, `NIXIE_RESTIC_BINARY=${binary}\n`);
}

if (import.meta.main) {
  await runCLI();
}
