import type { PastedSpan } from '../messages/types.ts';

// The parts of the spans that fall inside the shown stretch of a text, counted from its start.
export function pickShownSpans(
  spans: readonly PastedSpan[],
  start: number,
  end: number,
): readonly PastedSpan[] {
  return spans
    .filter((span) => span.start < end && span.end > start)
    .map((span) => ({
      start: Math.max(span.start, start) - start,
      end: Math.min(span.end, end) - start,
      source: span.source,
    }));
}
