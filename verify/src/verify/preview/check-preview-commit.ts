import { WringerError } from '@wringer/core';
import type { Host } from '@wringer/core';
import { $ } from 'bun';
import { pickCommitRefusal } from './pick-commit-refusal.ts';
import { collectExtraPaths, pickSourceRefusal } from './pick-source-refusal.ts';
import { readCommittedSources } from './read-committed-sources.ts';
import { readIgnoredPaths } from './read-ignored-paths.ts';
import { readServedCommit } from './read-served-commit.ts';
import { servedBlobsArgv } from './served-blobs-argv.ts';

const previewRefusalHint =
  'Push this commit, then run `bun verify attach --restart`, which opens the preview link and so rebuilds the preview, until it passes. Then run `bun verify doctor` again.';

// The checkout can move on while a container from an older build still serves, so the doctor also
// compares the container's files with this tree. A doctor check's exec refuses every raw command,
// so the check runs its reads on the preview's host itself.
export async function checkPreviewCommit(host: Host): Promise<{ commit: string }> {
  const served = await readServedCommit(host);
  const head = await $`git rev-parse HEAD`.quiet().text();

  const commitRefusal = pickCommitRefusal(served, head);

  if (commitRefusal !== null) {
    throw new WringerError('check-failed', { message: commitRefusal, hint: previewRefusalHint });
  }

  await checkServedSources(host);

  return { commit: served };
}

async function checkServedSources(host: Host): Promise<void> {
  const listed = await host.run({ argv: servedBlobsArgv, access: 'read-only' });

  if (listed.exitCode !== 0) {
    throw new WringerError('environment', {
      message: `the preview's nixie container could not list its sources: ${listed.stderr.trim()}`,
      hint: 'Open the preview link on the pull request, wait for the preview to serve, then run `bun verify doctor` again.',
    });
  }

  const root = process.cwd();

  const committed = await readCommittedSources(root);

  const extras = collectExtraPaths(committed, listed.stdout);

  const ignored = await readIgnoredPaths(root, extras);

  const refusal = pickSourceRefusal({ committed, served: listed.stdout, ignored });

  if (refusal !== null) {
    throw new WringerError('check-failed', { message: refusal, hint: previewRefusalHint });
  }
}
