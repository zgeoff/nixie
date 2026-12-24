import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import { toSettledResult } from '@zgeoff/std';
import { controlRoutes } from '../harness/control-routes.ts';
import { postControl } from '../post-control.ts';

// The commit that the preview was built from. A verdict's warning posts this error on the public pull
// request, so it leaves out the cause, which can name the preview's private address.
export async function readServedCommit(http: HttpClient): Promise<string> {
  const asked = await toSettledResult(postControl(http, controlRoutes.health, {}));

  const commit = asked.status === 'fulfilled' ? asked.value.commit : null;

  if (commit === null) {
    throw new WringerError('environment', {
      message: 'the preview named no commit',
      hint: 'Open the preview link on the pull request, wait for the preview to serve, then run `bun verify attach --restart`.',
    });
  }

  return commit;
}
