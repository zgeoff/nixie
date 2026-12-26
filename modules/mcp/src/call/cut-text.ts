// The text as it is, or its start with a last line that gives the whole length.
export function cutText(text: string, limitChars: number): string {
  if (text.length <= limitChars) {
    return text;
  }

  // A character that takes two places loses both when the cut falls between them.
  const isSplit = (text.codePointAt(limitChars - 1) ?? 0) > 0xff_ff;
  const end = isSplit ? limitChars - 1 : limitChars;
  const kept = text.slice(0, end);
  const shown = limitChars.toLocaleString('en-US');

  return `${kept}\n[the server sent ${text.length.toLocaleString('en-US')} characters, and these are the first ${shown}]`;
}
