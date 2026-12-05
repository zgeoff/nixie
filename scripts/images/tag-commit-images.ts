import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { readSandboxManifest } from '../lib/read-sandbox-manifest.ts';

// Stores each image of the run under the commit's tag, such as sha-c4a1…, so the commit's images
// stay findable by the commit. A release tags by digest and never reads this tag. A rerun of the
// run builds the images again and moves each tag to the new build.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('tag-commit-images.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const tag = `sha-${getStepEnv(process.env, 'SHA')}`;

  const refs = [
    ...Object.values(readSandboxManifest('apps/server/sandbox-manifest.json')),
    ...['BACKUP', 'WEB', 'NIXIE'].map((name) => getStepEnv(process.env, name)),
  ];

  for (const ref of refs) {
    const repository = ref.split('@')[0] ?? '';

    await $`docker buildx imagetools create --prefer-index=false --tag ${`${repository}:${tag}`} ${ref}`;

    console.log(`stored ${ref} as ${repository}:${tag}`);
  }
}

if (import.meta.main) {
  await runCLI();
}
