import { WringerError } from '@wringer/core';
import type { Endpoints } from '@wringer/core';
import { parsePreviewLink } from './parse-preview-link.ts';
import { pickLinkRefusal } from './pick-link-refusal.ts';
import { readPullRequest } from './read-pull-request.ts';

// The preview's own origin. Opening the pull request's preview link boots the preview, or wakes it,
// and the link redirects to the preview's origin only once the preview serves the head commit.
export async function readPreviewEndpoints(): Promise<Endpoints> {
  const pullRequest = await readPullRequest();

  const link = parsePreviewLink(pullRequest.comments);

  if (link === null) {
    throw new WringerError('environment', {
      message: `Pull request ${String(pullRequest.number)} has no preview link: the preview service has not commented yet, or the preview has ended.`,
      hint: 'The preview service comments on each pull request it builds; wait for the comment, then run `bun verify attach` again.',
    });
  }

  const opened = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });

  const location = opened.headers.get('location');

  if (opened.status < 300 || opened.status >= 400 || location === null) {
    const refusal = pickLinkRefusal(opened.status);

    throw new WringerError('environment', {
      message: `The preview of pull request ${String(pullRequest.number)} ${refusal.reason}.`,
      hint: refusal.hint,
    });
  }

  return { web: new URL(location, link).origin };
}
