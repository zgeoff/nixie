import type { PastedSpan } from '../types.ts';

// The spans to keep: all of them when each lies inside the text, after the one before it, and holds
// at least one code unit. Any other list can't be placed, so the whole message reads as the user's
// own words.
export function pickPastedSpans(text: string, spans: readonly PastedSpan[]): readonly PastedSpan[] {
  const isPlaced = spans.every(
    (span, index) =>
      span.start < span.end &&
      span.end <= text.length &&
      span.start >= (spans[index - 1]?.end ?? 0),
  );

  return isPlaced ? spans : [];
}
