export interface TextPage {
  readonly start: number;
  readonly end: number;

  // Where the next page starts, or null when this page reaches the end.
  readonly next: number | null;
}

// The page of text from start that fits the bytes, measured as JSON escapes it, so quotes, newlines
// and text outside ASCII count at their size in a result. A page holds at least one code point, so
// a reader that pages on always reaches the end.
export function pickTextPage(text: string, start: number, maxBytes: number): TextPage {
  const encoder = new TextEncoder();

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
