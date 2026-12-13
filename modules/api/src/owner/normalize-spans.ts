import type { Span } from '@heynixie/contract';

interface NormalizedSpans {
  readonly spans: readonly Span[];
  readonly labelled: 'as_sent' | 'unknown';
}

// Spans that do not cover the text from its start to its end, in order, make the whole message one
// typed span, as the client does for an edit it cannot place.
export function normalizeSpans(text: string, spans: readonly Span[]): NormalizedSpans {
  if (text === '') {
    return { spans: [], labelled: spans.length === 0 ? 'as_sent' : 'unknown' };
  }

  if (isSpanCover(text, spans)) {
    return { spans, labelled: 'as_sent' };
  }

  return { spans: [{ start: 0, end: text.length, source: 'typed' }], labelled: 'unknown' };
}

function isSpanCover(text: string, spans: readonly Span[]): boolean {
  if (spans.length === 0) {
    return false;
  }

  const covered = spans.reduce<number | null>(
    (end, span) => (end === span.start && span.end > span.start ? span.end : null),
    0,
  );

  // Span offsets count UTF-16 code units, as a JavaScript string's length does.
  return covered === text.length;
}
