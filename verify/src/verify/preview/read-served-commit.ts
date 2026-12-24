import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import { controlRoutes } from '../harness/control-routes.ts';
import { postControl } from '../post-control.ts';

// The commit that the preview was built from.
export async function readServedCommit(http: HttpClient): Promise<string> {
  const health = await postControl(http, controlRoutes.health, {});

  if (health.commit === null) {
    throw new WringerError('environment', {
      message: 'the preview names no commit, because it was not built from a detached checkout',
      hint: 'Open the preview link on the pull request, then run `bun verify attach --restart`.',
    });
  }

  return health.commit;
}
