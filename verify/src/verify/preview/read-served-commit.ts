import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';

// Any other answer means that the preview is down or was built another way, so the agent rebuilds it.
// A plain error here would reach the agent as `internal`, which says the CLI has a bug.
export async function readServedCommit(http: HttpClient): Promise<string> {
  const answer = await http.request({ path: '/preview/commit', evidence: false });

  const commit = answer.body.trim();

  if (answer.status !== 200 || !/^[0-9a-f]{40}$/u.test(commit)) {
    throw new WringerError('environment', {
      message: `the preview named no commit: /preview/commit answered ${String(answer.status)}`,
      hint: 'Open the preview link on the pull request, wait for the preview to serve, then run `bun verify attach --restart`.',
    });
  }

  return commit;
}
