import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import { $ } from 'bun';
import { pickCommitRefusal } from './pick-commit-refusal.ts';
import { readServedCommit } from './read-served-commit.ts';

export async function checkPreviewCommit(http: HttpClient): Promise<{ commit: string }> {
  const served = await readServedCommit(http);
  const head = await $`git rev-parse HEAD`.quiet().text();

  const refusal = pickCommitRefusal(served, head);

  if (refusal !== null) {
    throw new WringerError('check-failed', {
      message: refusal,
      hint: 'Push this commit, then run `bun verify attach --restart`, which opens the preview link and so rebuilds the preview, until it passes. Then run `bun verify doctor` again.',
    });
  }

  return { commit: served };
}
