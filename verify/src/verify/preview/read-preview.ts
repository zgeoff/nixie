import { WringerError } from '@wringer/core';
import { z } from 'zod';
import { previewSchema } from './preview-schema';
import type { PullRequest } from './read-pull-request';
import { runPreviewService } from './run-preview-service';
import type { Preview } from './types';

type Env = Readonly<Record<string, string | undefined>>;

// The preview of the pull request, as the preview service's records hold it. The service lists the
// newest first, and leaves out the ended ones.
export async function readPreview(
  env: Env,
  readPullRequest: () => Promise<PullRequest>,
): Promise<Preview> {
  const pullRequest = await readPullRequest();

  const listed = await runPreviewService(
    env,
    ['list', '--repo', pullRequest.repo, '--pull-request', String(pullRequest.number)],
    AbortSignal.timeout(60_000),
  );

  const [preview] = z.array(previewSchema).parse(listed);

  if (preview === undefined) {
    throw new WringerError('environment', {
      message: `Pull request ${String(pullRequest.number)} has no preview yet.`,
      hint: 'The preview service makes one for each open pull request; wait a minute, then run `bun verify attach` again.',
    });
  }

  return preview;
}
