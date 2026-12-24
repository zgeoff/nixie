// The marks that JSON leaves as they are, and that a reader may take for a line break.
const LINE_BREAKS = /[\u0085\u2028\u2029]/gu;

// Words from outside nixie in quotes on one line. Each quote and line break in them is escaped, so they
// can't end early and pass for nixie's.
export function renderOutsideLine(text: string): string {
  return JSON.stringify(text).replaceAll(
    LINE_BREAKS,
    (mark) => `\\u${(mark.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`,
  );
}
