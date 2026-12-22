// A link tag, such as `[L4]` or `[L4 · example.org/x]`.
const linkTagPattern = /\[L\d+(?: · [^\]]*)?\]/gu;

// The place of each link tag in a text, in UTF-16 code units, which a cut into parts never falls
// inside.
export function collectLinkTagSpans(text: string): { start: number; end: number }[] {
  return [...text.matchAll(linkTagPattern)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}
