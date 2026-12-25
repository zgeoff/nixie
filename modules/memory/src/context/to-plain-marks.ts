// Every quote mark and prime, with the low ones that Unicode files as opening brackets.
const QUOTE_MARKS =
  /[\p{Pi}\p{Pf}"\u{2B9}\u{2BA}\u{2032}-\u{2037}\u{2057}\u{201A}\u{201E}\u{2E42}\u{301D}-\u{301F}]/gu;

// Words of memory with only two kinds of mark left in them: a plain apostrophe for each quote mark, and
// a round bracket for each bracket. So a tag or a straight double quote around them is always nixie's.
export function toPlainMarks(text: string): string {
  return text
    .normalize('NFKC')
    .replaceAll(QUOTE_MARKS, "'")
    .replaceAll(/[\p{Ps}<]/gu, '(')
    .replaceAll(/[\p{Pe}>]/gu, ')');
}
