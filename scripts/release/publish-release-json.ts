import { appendFileSync, chmodSync, copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { writePinnedRecipe } from '../compose/write-pinned-recipe.ts';
import { getStepEnv } from '../lib/get-step-env.ts';
import { buildReleaseJSON } from './build-release-json.ts';
import { configSchemaPath, readReleaseChanges } from './read-release-changes.ts';

// Uploads what a deployment takes from a release: the settings schema, the Compose folder on the
// release's images, its compose.yaml alone for an upgrade, and release.json last, so whoever finds
// release.json finds the rest. A rerun uploads only what the release lacks, and replaces nothing.
async function runCLI(): Promise<void> {
  const tag = getStepEnv(process.env, 'TAG');
  const folder = mkdtempSync(join(getStepEnv(process.env, 'RUNNER_TEMP'), 'release-'));

  const release = buildReleaseJSON({
    version: getStepEnv(process.env, 'VERSION'),
    commit: getStepEnv(process.env, 'SHA'),
    images: {
      nixie: getStepEnv(process.env, 'NIXIE'),
      backup: getStepEnv(process.env, 'BACKUP'),
      code: getStepEnv(process.env, 'CODE'),
    },
    changes: await readReleaseChanges(tag),
  });

  const text = `${JSON.stringify(release, null, 2)}\n`;
  const recipePath = join(folder, 'nixie');

  writePinnedRecipe(recipePath, release.images);

  // the person who unpacks it writes the storage's passwords and nixie's tokens into these
  chmodSync(join(recipePath, 'backup.env'), 0o600);
  chmodSync(join(recipePath, 'secrets'), 0o700);

  await $`tar -czf ${join(folder, 'nixie-compose.tar.gz')} -C ${folder} nixie`;

  copyFileSync(join(recipePath, 'compose.yaml'), join(folder, 'compose.yaml'));
  copyFileSync(configSchemaPath, join(folder, 'config.schema.json'));
  writeFileSync(join(folder, 'release.json'), text);

  const held = await $`gh release view ${tag} --json assets --jq ${'.assets[].name'}`.text();

  const names = ['config.schema.json', 'nixie-compose.tar.gz', 'compose.yaml', 'release.json'];

  for (const name of names.filter((asset) => !held.split('\n').includes(asset))) {
    await $`gh release upload ${tag} ${join(folder, name)}`;
  }

  appendFileSync(
    getStepEnv(process.env, 'GITHUB_STEP_SUMMARY'),
    `## release.json\n\n\`\`\`json\n${text}\`\`\`\n`,
  );
}

if (import.meta.main) {
  await runCLI();
}
