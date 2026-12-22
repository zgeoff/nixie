// Text as Markdown code, fenced by more backticks than it holds in a row, so a backtick inside the
// text never ends the span early.
export function renderCodeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);

  return longest === 0 ? `${fence}${text}${fence}` : `${fence} ${text} ${fence}`;
}
