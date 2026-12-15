import { isOutsideSources } from './is-outside-sources';
import { renderOutsideResult } from './render-outside-result';
import { renderOutsideText } from './render-outside-text';
import type { Settled } from './types';

// The one text block a result reaches the model as, or null for a typed result that reaches it as
// structured content alone. The caller passes the mint of the fence ID, so a caller that stores the
// text and renders it again gets the same bytes.
export function renderResultText(settled: Settled, mint: () => string): string | null {
  const reply = settled.reply;

  if (reply.kind === 'text') {
    return reply.isOutside === true ? renderOutsideText(reply.text, mint) : reply.text;
  }

  // Outside text reaches the model inside the one fence, and never as structured content.
  if (isOutsideSources(settled.sources)) {
    return renderOutsideResult(reply.result, mint);
  }

  return reply.images.length === 0 ? null : JSON.stringify(reply.result);
}
