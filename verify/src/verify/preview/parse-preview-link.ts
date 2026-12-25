import type { PullRequestComment } from './read-pull-request.ts';

// The preview service's comment holds this marker and, until the preview ends, its link. Anyone can
// post the same text on a public pull request, so only the service's own comment counts. GitHub
// refuses a bracket in a person's login.
const previewBot = 'zgeoff-stickybeak[bot]';
const marker = '<!-- preview -->';

export function parsePreviewLink(comments: readonly PullRequestComment[]): URL | null {
  const comment = comments.findLast(
    (posted) => posted.author === previewBot && posted.body.includes(marker),
  );

  const link = comment?.body.match(/\*\*Preview:\*\*\s+\[open\]\((?<link>[^)\s]+)\)/u)?.groups?.[
    'link'
  ];

  return link === undefined || !URL.canParse(link) ? null : new URL(link);
}
