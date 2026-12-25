import type { PullRequestComment } from './read-pull-request.ts';

// The preview service's comment holds this marker and its link, or once the preview ends, only the
// words that say so. Anyone can post the same text on a public pull request, so only the service's
// own comment counts. GitHub refuses a bracket in a person's login.
const previewBot = 'zgeoff-stickybeak[bot]';
const marker = '<!-- preview -->';
const endedText = '**Preview:** ended.';

type PreviewLink = { kind: 'open'; url: URL } | { kind: 'ended' } | { kind: 'missing' };

export function parsePreviewLink(comments: readonly PullRequestComment[]): PreviewLink {
  const comment = comments.findLast(
    (posted) => posted.author === previewBot && posted.body.includes(marker),
  );

  if (comment?.body.includes(endedText) === true) {
    return { kind: 'ended' };
  }

  const link = comment?.body.match(/\*\*Preview:\*\*\s+\[open\]\((?<link>[^)\s]+)\)/u)?.groups?.[
    'link'
  ];

  return link === undefined || !URL.canParse(link)
    ? { kind: 'missing' }
    : { kind: 'open', url: new URL(link) };
}
