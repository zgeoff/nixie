// The marks that a reader takes for a double quote, single ones side by side among them, and those that
// turn or break the line.
const MISLEADING =
  /[\p{Bidi_Control}\p{Zl}\p{Zp}\u00AB\u00BB\u02BA\u02DD\u02EE\u201C-\u201F\u2033\u2036\u275D\u275E\u3003\u301D-\u301F\uFF02]|['`\u00B4\u02B9\u02BB-\u02BD\u2018-\u201B\u2032\u2035\u275B\u275C\uFF07]{2,}/gu;

// A task's name in quotes that nothing in it can close, as a card quotes every other value. A mark that
// could close them for a reader shows as its code, such as U+201D.
export function renderQuotedName(name: string): string {
  return JSON.stringify(name).replaceAll(MISLEADING, (marks) =>
    Array.from(marks, (mark) => toCode(mark)).join(''),
  );
}

function toCode(mark: string): string {
  return `U+${(mark.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}
