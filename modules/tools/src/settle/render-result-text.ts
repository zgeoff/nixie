import type { JSONObject } from '@heynixie/log/records';
import { mintBlockID, renderFenced } from '@heynixie/wire/text';
import type { Settled } from './types';

// The one text block a result reaches the model as, or null for a typed result that reaches it as
// structured content alone.
export function renderResultText(settled: Settled): string | null {
  const reply = settled.reply;

  if (reply.kind === 'text') {
    return reply.isOutside === true ? renderFencedText(reply.text) : reply.text;
  }

  // Outside text reaches the model inside the one fence, and never as structured content.
  if (isUntrustedResult(settled)) {
    return renderFencedResult(reply.result);
  }

  return reply.images.length === 0 ? null : JSON.stringify(reply.result);
}

function renderFencedText(text: string): string {
  return renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted' },
    text,
    fence: mintBlockID(),
  });
}

// A result is outside text when every one of its fields is untrusted. A result that mixes sources
// reaches the model as it is, and its tool marks its own outside fields.
function isUntrustedResult(settled: Settled): boolean {
  const sources = Object.values(settled.sources);

  return sources.every((source) => source === 'untrusted');
}

// A result of one text field reads as that text, and any other result as its JSON.
function renderFencedResult(result: JSONObject): string {
  const keys = Object.keys(result);
  const text = result['text'];
  const body = keys.length === 1 && typeof text === 'string' ? text : JSON.stringify(result);

  return renderFencedText(body);
}
