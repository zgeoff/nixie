import type { PastedSpans } from './pasted-spans-schema.ts';

// Whether each span holds some of the text and starts where the one before it ended or later. One bad
// span would make the whole message read as the user's own words.
export function isPastedPlaced(text: string, spans: PastedSpans): boolean {
  return spans.every(
    (span, index) =>
      span.start < span.end &&
      span.end <= text.length &&
      span.start >= (spans[index - 1]?.end ?? 0),
  );
}
