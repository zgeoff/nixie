import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';

// Pulls each image with no sign-in, as a deployment does, and fails when one doesn't pull. A registry
// makes each new package private, so the first release of an image fails here until you open it.
async function runCLI(): Promise<void> {
  const images = ['CODE', 'COMPUTER', 'DRAW', 'BACKUP', 'NIXIE'].map((name) =>
    getStepEnv(process.env, name),
  );

  const signedOut = mkdtempSync(join(tmpdir(), 'nixie-signed-out-'));

  try {
    for (const ref of images) {
      const pulled = await $`docker pull --quiet --platform linux/amd64 ${ref}`
        .env({ ...process.env, DOCKER_CONFIG: signedOut })
        .nothrow();

      if (pulled.exitCode !== 0) {
        console.log(
          `::error::${ref} doesn't pull with no sign-in. Make the package public in its settings, then run the failed jobs again.`,
        );

        process.exitCode = 1;
      }
    }
  } finally {
    rmSync(signedOut, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await runCLI();
}
