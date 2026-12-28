import { appendFileSync, copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { buildReleaseJSON } from './build-release-json.ts';
import { configSchemaPath, readReleaseChanges } from './read-release-changes.ts';

// Uploads the settings schema, then release.json, so whoever finds release.json finds the schema that
// it names. A rerun uploads only what the release lacks, and replaces nothing.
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
      computer: getStepEnv(process.env, 'COMPUTER'),
      draw: getStepEnv(process.env, 'DRAW'),
    },
    changes: await readReleaseChanges(tag),
  });

  const text = `${JSON.stringify(release, null, 2)}\n`;

  copyFileSync(configSchemaPath, join(folder, 'config.schema.json'));
  writeFileSync(join(folder, 'release.json'), text);

  const held =
    await $`gh release view ${tag} --json assets --jq ${'.assets[] | select(.state == "uploaded") | .name'}`.text();

  const names = ['config.schema.json', 'release.json'];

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
