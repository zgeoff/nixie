import type { PastedSpan } from '../../../system/unsent/types.ts';
import { buildTrimmedMessage } from './build-trimmed-message.ts';
import type { ComposedMessage, Draft, Span } from './types.ts';

// The draft as it goes out, or null when it holds nothing to send.
export function toComposedMessage(draft: Draft): ComposedMessage | null {
  const trimmed = buildTrimmedMessage(draft);

  if (trimmed.text === '' && draft.files.length === 0) {
    return null;
  }

  return {
    text: trimmed.text,
    pasted: trimmed.spans.flatMap((span) => toPastedSpan(span)),
    files: draft.files.map((attached) => attached.file),
  };
}

function toPastedSpan(span: Span): PastedSpan[] {
  return span.source === 'typed' ? [] : [{ start: span.start, end: span.end, source: span.source }];
}
