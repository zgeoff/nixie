import { collectFittingMatches } from './collect-fitting-matches.ts';
import { collectTextMatches } from './collect-text-matches.ts';
import type { TextMatch } from './collect-text-matches.ts';
import { collectTextParts } from './collect-text-parts.ts';

export interface PartQuery {
  readonly part?: number | 'all' | undefined;
  readonly find?: string | undefined;
  readonly partBytes: number;
}

export type ReadPart =
  | {
      readonly kind: 'shown';
      readonly body: string;
      readonly part: number;
      readonly parts: number;
      readonly matches: readonly TextMatch[] | null;
    }
  | {
      readonly kind: 'refused';
      readonly refusal: { readonly kind: 'no-match' | 'no-part'; readonly parts: number };
    };

// What the matches may take of a part's bytes.
const MATCH_BYTES = 4000;

// One part of a text, from 1: the one asked for, or the one that holds the first match.
export function pickReadPart(text: string, query: PartQuery): ReadPart {
  if (query.part === 'all') {
    return { kind: 'shown', body: text, part: 1, parts: 1, matches: null };
  }

  if (query.find === undefined) {
    const parts = collectTextParts(text, query.partBytes);
    const part = query.part ?? 1;
    const body = parts[part - 1];

    return body === undefined
      ? { kind: 'refused', refusal: { kind: 'no-part', parts: parts.length } }
      : { kind: 'shown', body, part, parts: parts.length, matches: null };
  }

  // Cut as a read by its number cuts it, so the part a match names is the part that number gives.
  const parts = collectTextParts(text, query.partBytes);
  const matches = collectFittingMatches(collectTextMatches(text, parts, query.find), MATCH_BYTES);
  const [first] = matches;

  return first === undefined
    ? { kind: 'refused', refusal: { kind: 'no-match', parts: parts.length } }
    : {
        kind: 'shown',
        body: parts[first.part - 1] ?? '',
        part: first.part,
        parts: parts.length,
        matches,
      };
}
