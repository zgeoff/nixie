export interface TextPage {
  readonly start: number;
  readonly end: number;

  // Where the next page starts, or null when this page reaches the end.
  readonly next: number | null;
}

// The page of text from start, or from the character start lies inside, that fits the bytes as JSON
// escapes them. A page holds at least one code point, so a reader that pages on reaches the end.
export function pickTextPage(text: string, from: number, maxBytes: number): TextPage {
  const encoder = new TextEncoder();

  const start = from > 0 && (text.codePointAt(from - 1) ?? 0) > 0xff_ff ? from - 1 : from;
  let end = start;
  let used = 0;

  while (end < text.length) {
    const point = String.fromCodePoint(text.codePointAt(end) ?? 0);
    const size = encoder.encode(JSON.stringify(point)).length - 2;

    if (end > start && used + size > maxBytes) {
      break;
    }

    used += size;
    end += point.length;
  }

  return { start, end, next: end >= text.length ? null : end };
}
