import type { JSONObject } from '@heynixie/log/records';
import { renderFenced } from '@heynixie/wire/text';
import type { Settled } from './types';

// The one text block a result reaches the model as, or null for a typed result that reaches it as
// structured content alone. The caller passes the mint of the fence ID, so a caller that stores the
// text and renders it again gets the same bytes.
export function renderResultText(settled: Settled, mint: () => string): string | null {
  const reply = settled.reply;

  if (reply.kind === 'text') {
    return reply.isOutside === true ? renderFencedText(reply.text, mint) : reply.text;
  }

  // Outside text reaches the model inside the one fence, and never as structured content.
  if (isUntrustedResult(settled)) {
    return renderFencedResult(reply.result, mint);
  }

  return reply.images.length === 0 ? null : JSON.stringify(reply.result);
}

function renderFencedText(text: string, mint: () => string): string {
  return renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted' },
    text,
    fence: mint(),
  });
}

// A result is outside text when every one of its fields is untrusted. A result that mixes sources
// reaches the model as it is, and its tool marks its own outside fields.
function isUntrustedResult(settled: Settled): boolean {
  const sources = Object.values(settled.sources);

  return sources.every((source) => source === 'untrusted');
}

// A result of one text field reads as that text, and any other result as its JSON.
function renderFencedResult(result: JSONObject, mint: () => string): string {
  const keys = Object.keys(result);
  const text = result['text'];
  const body = keys.length === 1 && typeof text === 'string' ? text : JSON.stringify(result);

  return renderFencedText(body, mint);
}
