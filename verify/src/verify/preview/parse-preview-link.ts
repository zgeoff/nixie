import type { PullRequestComment } from './read-pull-request.ts';

// The preview service's comment on a pull request holds this marker and its link, as
// `**Preview:** <link>`. Anyone can post the same text on a public pull request, so only the
// service's own comment counts. GitHub refuses a bracket in a person's login.
const previewBot = 'zgeoff-preview-bot[bot]';
const marker = '<!-- cloud-preview -->';

export function parsePreviewLink(comments: readonly PullRequestComment[]): URL | null {
  const comment = comments.findLast(
    (posted) => posted.author === previewBot && posted.body.includes(marker),
  );

  const link = comment?.body.match(/\*\*Preview:\*\*\s+(?<link>\S+)/u)?.groups?.['link'];

  return link === undefined || !URL.canParse(link) ? null : new URL(link);
}
