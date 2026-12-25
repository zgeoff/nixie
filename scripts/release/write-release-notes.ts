import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { buildReleaseNotes } from './build-release-notes.ts';
import { formatTaggedImage } from './format-tagged-image.ts';
import { readReleaseChanges } from './read-release-changes.ts';

const HEADING = '\n## Images\n';

// Writes the release's notes to body.md in RUNNER_TEMP, with the images and what an upgrade does below
// what the release already says. A rerun writes the same notes, because it replaces its own part.
async function runCLI(): Promise<void> {
  const tag = getStepEnv(process.env, 'TAG');
  const version = getStepEnv(process.env, 'VERSION');

  const images = ['NIXIE', 'BACKUP', 'CODE', 'COMPUTER', 'DRAW'].map((name) =>
    formatTaggedImage(getStepEnv(process.env, name), version),
  );

  const published = await $`gh release view ${tag} --json body --jq .body`.text();

  const [said = ''] = published.split(HEADING);

  const changes = await readReleaseChanges(tag);

  const notes = `${said.trimEnd()}\n${buildReleaseNotes(images, changes)}`;

  writeFileSync(join(getStepEnv(process.env, 'RUNNER_TEMP'), 'body.md'), notes);
  appendFileSync(getStepEnv(process.env, 'GITHUB_STEP_SUMMARY'), notes);
}

if (import.meta.main) {
  await runCLI();
}
