import { isPastedPlaced, pastedSpansSchema } from '@heynixie/conversation/import';
import type { PastedSpans } from '@heynixie/conversation/import';
import { pickObject } from './pick-object.ts';

// The parts of a v1 message that were pasted or dropped. v1 also kept a span for each typed part,
// which v2 leaves unsaid. Spans that don't fit the text are all dropped, as a post drops them.
export function pickPastedSpans(text: string, spans: unknown): PastedSpans {
  const untyped = Array.isArray(spans)
    ? spans.filter((span: unknown) => pickObject(span)?.['source'] !== 'typed')
    : [];

  const parsed = pastedSpansSchema.safeParse(untyped);

  return parsed.success && isPastedPlaced(text, parsed.data) ? parsed.data : [];
}
