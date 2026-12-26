import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { findCredentialBreach } from './find-credential-breach.ts';

// Reads the recipe in RECIPE_DIR as Compose would start it, with its two env files.
if (import.meta.main) {
  const config: unknown = await $`docker compose --file compose.yaml config --format json`
    .cwd(getStepEnv(process.env, 'RECIPE_DIR'))
    .json();

  const breach = findCredentialBreach(config);

  if (breach === null) {
    console.log('the backup credentials stay apart');
  } else {
    console.log(`::error::${breach}`);

    process.exitCode = 1;
  }
}
