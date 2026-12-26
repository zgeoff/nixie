import { readFileSync } from 'node:fs';
import { $ } from 'bun';
import { findPinnedBinary } from '../lib/find-pinned-binary.ts';
import { getStepEnv } from '../lib/get-step-env.ts';

const binariesPath = 'apps/backup-job/binaries.txt';

// The first line of a job that starts and finds no settings.
const startedLine = 'refused no-setting: set NIXIE_BACKUP_DATA_REPOSITORY';

// The backup image holds the restic that the binaries file pins, and starts the job with no network
// and a read-only root, as a deployment runs it.
async function runCLI(): Promise<void> {
  const image = getStepEnv(process.env, 'BACKUP');
  const pinned = findPinnedBinary(readFileSync(binariesPath, 'utf8'), 'restic');
  const hardened = ['--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL'];

  const version = await $`docker run ${hardened} --entrypoint restic ${image} version`.text();

  process.stdout.write(version);

  if (pinned === null || !version.startsWith(`restic ${pinned.version} `)) {
    console.log(`::error::the backup image runs another restic than ${binariesPath} pins`);

    process.exitCode = 1;
  }

  const started = await $`docker run ${hardened} ${image}`.nothrow().text();

  if (!started.startsWith(startedLine)) {
    console.log(`::error::the job in the backup image printed no "${startedLine}": ${started}`);

    process.exitCode = 1;
  }
}

if (import.meta.main) {
  await runCLI();
}
