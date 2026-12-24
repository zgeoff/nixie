import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import { $ } from 'bun';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';
import { pickCommitRefusal } from './preview/pick-commit-refusal.ts';
import { readServedCommit } from './preview/read-served-commit.ts';

// Checks that nixie runs, and that a preview was built from the commit that this tree is at.
export async function checkNixie(
  target: string,
  http: HttpClient,
): Promise<{ commit: string; model: string }> {
  const health = await postControl(http, controlRoutes.health, {});

  if (!health.isNixieRunning) {
    throw new WringerError('check-failed', {
      message: 'nixie exited, and is starting again',
      hint: 'Run `bun verify doctor` again.',
    });
  }

  if (target !== 'preview') {
    return { commit: 'worktree', model: health.model };
  }

  const served = await readServedCommit(http);
  const head = await $`git rev-parse HEAD`.quiet().text();

  const refusal = pickCommitRefusal(served, head);

  if (refusal !== null) {
    throw new WringerError('check-failed', {
      message: refusal,
      hint: 'Push this commit, then run `bun verify attach --restart`, which opens the preview link and so rebuilds the preview, until it passes. Then run `bun verify doctor` again.',
    });
  }

  return { commit: served, model: health.model };
}
