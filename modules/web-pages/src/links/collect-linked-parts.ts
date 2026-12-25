import { parseLinkMarks } from '@heynixie/page-text';
import type { MarkedTextPart } from '@heynixie/page-text';
import type { LinkedSource } from '../types.ts';

export interface LinkedParts {
  readonly parts: readonly MarkedTextPart[];

  // what each mark's index names
  readonly targets: readonly string[];
}

// Puts a mark in place of each URL that the text writes out, beside the marks that it has. A URL that
// the mark after it names already goes, so one link shows once.
export function collectLinkedParts(source: LinkedSource): LinkedParts {
  const targets = [...source.links];
  const marked = parseLinkMarks(source.text);
  const parts: MarkedTextPart[] = [];

  for (const [index, part] of marked.entries()) {
    if (typeof part !== 'string') {
      parts.push(part);
      continue;
    }

    const next = marked[index + 1];
    const nextTarget = typeof next === 'object' ? source.links[next.link] : undefined;

    parts.push(...collectWritten(part, targets, nextTarget));
  }

  return { parts, targets };
}

const WRITTEN_URL = /https?:\/\/[^\s<>"'`\u{E000}\u{E001}]+/giu;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}]+$/u;

function collectWritten(
  text: string,
  targets: string[],
  nextTarget: string | undefined,
): MarkedTextPart[] {
  const parts: MarkedTextPart[] = [];
  let start = 0;

  for (const match of text.matchAll(WRITTEN_URL)) {
    const url = match[0].replace(TRAILING_PUNCTUATION, '');
    const end = match.index + url.length;

    if (!URL.canParse(url)) {
      continue;
    }

    parts.push(text.slice(start, match.index));

    const isNamedNext =
      nextTarget !== undefined &&
      text.slice(end).trim() === '' &&
      URL.parse(url)?.href === URL.parse(nextTarget)?.href;

    if (!isNamedNext) {
      parts.push({ link: targets.length });
      targets.push(url);
    }

    start = end;
  }

  parts.push(text.slice(start));

  return parts.filter((part) => part !== '');
}
