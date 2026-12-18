import type { PastedSpan } from '@heynixie/agent';
import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';

const SPANS = z.array(
  z.object({ start: z.number(), end: z.number(), source: z.enum(['pasted', 'dropped']) }),
);

// The user's text with each pasted or dropped part in v1's fence, so the model can tell someone else's
// words from theirs. The ID is random, so pasted text can't close its own fence, and it stays the
// same on every request. Spans that don't fit the text leave it as it is.
export function renderTypedText(text: string, spans: unknown, blockID: string): string {
  const parsed = SPANS.safeParse(spans);

  if (!parsed.success) {
    return text;
  }

  const ordered = parsed.data.toSorted((left, right) => left.start - right.start);
  let rendered = '';
  let at = 0;

  for (const span of ordered) {
    if (span.start < at || span.end <= span.start || span.end > text.length) {
      return text;
    }

    const part = text.slice(span.start, span.end);

    rendered += `${text.slice(at, span.start)}<${span.source} id="${blockID}">${part}</${span.source} id="${blockID}">`;
    at = span.end;
  }

  return rendered + text.slice(at);
}

export function toPlainSpans(spans: readonly PastedSpan[]): JsonValue {
  return spans.map((span) => ({ start: span.start, end: span.end, source: span.source }));
}
