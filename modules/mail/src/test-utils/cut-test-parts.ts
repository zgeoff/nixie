import type { PartedText } from '../types';

// A stand-in for the web tools' cut into parts, for a test of ASCII text: a part ends at the limit,
// or before a link tag that the limit falls inside. The server wires the real one.
export function cutTestParts(linked: PartedText, limitBytes: number): string[] {
  const parts: string[] = [];
  let start = 0;

  while (start < linked.text.length) {
    let end = Math.min(start + limitBytes, linked.text.length);
    const spanned = linked.tags.find((tag) => tag.start < end && end < tag.end);

    if (spanned !== undefined && spanned.start > start) {
      end = spanned.start;
    }

    parts.push(linked.text.slice(start, end));

    start = end;
  }

  return parts.length === 0 ? [''] : parts;
}
