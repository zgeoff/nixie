// Text as Markdown code, fenced by more backticks than it holds in a row, so a backtick inside the
// text never ends the span early. Empty text is the plain word "empty": two backticks with nothing
// between them read as the start of a longer fence, and an empty span shows a reader nothing.
export function renderCodeSpan(text: string): string {
  if (text === '') {
    return 'empty';
  }

  const longest = Math.max(0, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);

  return longest === 0 ? `${fence}${text}${fence}` : `${fence} ${text} ${fence}`;
}
