import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';

// Copies the search model out of the built nixie image, and names its folder for the job's later
// steps, so the encoder's tests read the model that ships.
async function runCLI(): Promise<void> {
  const image = process.env['NIXIE_IMAGE'];
  const githubEnv = process.env['GITHUB_ENV'];
  const runnerTemp = process.env['RUNNER_TEMP'];

  if (image === undefined || githubEnv === undefined || runnerTemp === undefined) {
    console.error(
      'copy-image-encoder.ts runs only on a GitHub runner, with NIXIE_IMAGE set to the built image',
    );

    process.exitCode = 2;

    return;
  }

  const folder = join(runnerTemp, 'encoder');

  // The container never starts. It only holds the image's files for the copy.
  const created = await $`docker create ${image}`.text();

  const container = created.trim();

  try {
    await $`docker cp ${container}:/app/encoder ${folder}`;
  } finally {
    await $`docker rm ${container}`.quiet();
  }

  appendFileSync(githubEnv, `NIXIE_ENCODER_DIR=${folder}\n`);
}

if (import.meta.main) {
  await runCLI();
}
