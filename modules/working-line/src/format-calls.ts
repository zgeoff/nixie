import type { ThreadToolUse } from '@heynixie/agent';

// The calls as the model reads them, one a line. The words come with known secrets already cut, so
// a cut here never leaves a part of one.
export function formatCalls(
  calls: readonly Pick<ThreadToolUse, 'name' | 'input' | 'outcome' | 'result'>[],
): string {
  return calls
    .map((call) => {
      // Only its end says whether a call is private, so one that still runs shows its name alone.
      if (call.outcome === null) {
        return call.name;
      }

      return [call.name, cutBytes(call.input ?? ''), call.outcome, cutBytes(call.result ?? '')]
        .filter((part) => part !== '')
        .join(' ');
    })
    .join('\n');
}

// Room for what a call was given and for what came back, even when a page is very long.
const MAX_BYTES = 510;

function cutBytes(text: string): string {
  const bytes = new Uint8Array(MAX_BYTES);
  const encoded = new TextEncoder().encodeInto(text, bytes);

  return new TextDecoder().decode(bytes.subarray(0, encoded.written)).trim();
}
