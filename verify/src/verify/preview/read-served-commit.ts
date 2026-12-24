import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import { toSettledResult } from '@zgeoff/std';

// Any other answer means that the preview is down or was built another way, so the agent rebuilds it.
// A plain error here would reach the agent as `internal`, which says the CLI has a bug.
export async function readServedCommit(http: HttpClient): Promise<string> {
  const asked = await toSettledResult(http.request({ path: '/preview/commit', evidence: false }));

  // The driver's own error names the preview's private address, and a verdict's warning would post it
  // on the public pull request.
  if (asked.status === 'rejected') {
    throw new WringerError('environment', {
      message: 'the preview did not answer /preview/commit',
      hint: 'Open the preview link on the pull request, wait for the preview to serve, then run `bun verify attach --restart`.',
    });
  }

  const answer = asked.value;
  const commit = answer.body.trim();

  if (answer.status !== 200 || !/^[0-9a-f]{40}$/u.test(commit)) {
    throw new WringerError('environment', {
      message: `the preview named no commit: /preview/commit answered ${String(answer.status)}`,
      hint: 'Open the preview link on the pull request, wait for the preview to serve, then run `bun verify attach --restart`.',
    });
  }

  return commit;
}
