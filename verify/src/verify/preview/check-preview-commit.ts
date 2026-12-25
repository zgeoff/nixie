import { WringerError } from '@wringer/core';
import { $ } from 'bun';
import { pickCommitRefusal } from './pick-commit-refusal';
import { readServedCommit } from './read-served-commit';
import type { Preview } from './types';

export async function checkPreviewCommit(
  readPreview: () => Promise<Preview>,
): Promise<{ commit: string }> {
  const served = await readServedCommit(readPreview);
  const head = await $`git rev-parse HEAD`.quiet().text();

  const refusal = pickCommitRefusal(served, head);

  if (refusal !== null) {
    throw new WringerError('check-failed', {
      message: refusal,
      hint: 'Push this commit, run `bun verify attach --restart` until it passes, which deploys the pushed commit, then run `bun verify doctor` again.',
    });
  }

  return { commit: served };
}
