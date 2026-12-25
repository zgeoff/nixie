import { done, refuse } from '@heynixie/kernel';
import { collectPageMatches } from '../pages/collect-page-matches.ts';
import type { PageMatch } from '../pages/collect-page-matches.ts';
import type { StoredPage } from '../pages/types.ts';
import type { FetchOutput } from './fetch-output.ts';
import type { FetchRefusal } from './fetch-refusal.ts';
import type { PageView } from './types.ts';

export type FetchResult =
  | { readonly kind: 'done'; readonly value: FetchOutput }
  | { readonly kind: 'refused'; readonly refusal: FetchRefusal };

// What a call shows of a stored page: the part it asked for, or the one with its first match.
export function pickPageView(page: StoredPage, view: PageView, isCached: boolean): FetchResult {
  if (view.kind === 'part') {
    const text = page.parts[view.part - 1];

    return text === undefined
      ? refuse({ kind: 'no-part', pageID: page.pageID, parts: page.parts.length })
      : done(buildOutput(page, { part: view.part, text, isCached }));
  }

  const matches = collectPageMatches(page.parts, view.query);
  const [first] = matches;
  const text = first === undefined ? undefined : page.parts[first.part - 1];

  return first === undefined || text === undefined
    ? refuse({ kind: 'no-match', pageID: page.pageID, parts: page.parts.length })
    : done(buildOutput(page, { part: first.part, text, isCached, matches }));
}

interface ShownPart {
  readonly part: number;
  readonly text: string;
  readonly isCached: boolean;
  readonly matches?: readonly PageMatch[];
}

function buildOutput(page: StoredPage, shown: ShownPart): FetchOutput {
  return {
    url: page.url,
    status: page.status,
    contentType: page.contentType,
    pageID: page.pageID,
    part: shown.part,
    parts: page.parts.length,
    text: shown.text,
    isTruncated: page.isTruncated,
    isCached: shown.isCached,
    blocked: page.blocked,
    ...(shown.matches === undefined ? {} : { matches: [...shown.matches] }),
  };
}
