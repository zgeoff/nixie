// inside-character: start falls between the two halves of one character. past-end: start is at or
// past the end of a text, which no page's next ever is.
export type TextPage =
  | {
      readonly kind: 'page';
      readonly start: number;
      readonly end: number;

      // Where the next page starts, or null when this page reaches the end.
      readonly next: number | null;
    }
  | { readonly kind: 'inside-character' }
  | { readonly kind: 'past-end' };

// The longest page of text from start whose whole result fits the bytes, as measureBytes counts it
// for the page that ends at end. The count must grow with end. A page holds at least one code
// point, so a reader that pages on reaches the end.
export function pickTextPage(
  text: string,
  start: number,
  measureBytes: (end: number) => number,
  maxBytes: number,
): TextPage {
  if (start > 0 && start >= text.length) {
    return { kind: 'past-end' };
  }

  if (start > 0 && start < text.length && (text.codePointAt(start - 1) ?? 0) > 0xff_ff) {
    return { kind: 'inside-character' };
  }

  const ends = collectCodePointEnds(text, start);

  // The first end always counts, so only the ends after it are searched.
  let low = 0;
  let high = ends.length - 1;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (measureBytes(ends[middle] ?? start) <= maxBytes) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  const end = ends[low] ?? start;

  return { kind: 'page', start, end, next: end >= text.length ? null : end };
}

function collectCodePointEnds(text: string, start: number): readonly number[] {
  const ends: number[] = [];

  for (let end = start; end < text.length;) {
    end += String.fromCodePoint(text.codePointAt(end) ?? 0).length;

    ends.push(end);
  }

  return ends;
}
