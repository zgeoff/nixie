const SIDE_CHARS = 50;

// A text with about 50 characters on each side of a match, and an ellipsis where it is cut.
export function buildTextWindow(text: string, start: number, end: number): string {
  const from = Math.max(0, start - SIDE_CHARS);
  const to = Math.min(text.length, end + SIDE_CHARS);

  return `${from > 0 ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`;
}
