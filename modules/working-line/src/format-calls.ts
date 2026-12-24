import type { ThreadCall } from '@heynixie/agent';

// The calls as the model reads them, one a line. The words come with known secrets already cut, so
// a cut here never leaves a part of one.
export function formatCalls(
  calls: readonly Pick<ThreadCall, 'name' | 'input' | 'outcome' | 'result'>[],
): string {
  return calls
    .map((call) => {
      const given = cutBytes(`${call.name} ${call.input ?? ''}`);
      const cameBack = cutBytes(`${call.outcome ?? ''} ${call.result ?? ''}`);

      return `${given} ${cameBack}`.trim();
    })
    .join('\n');
}

// Room for both what a call was given and what came back, even when a page is very long.
const MAX_BYTES = 510;

function cutBytes(text: string): string {
  const bytes = new Uint8Array(MAX_BYTES);
  const encoded = new TextEncoder().encodeInto(text, bytes);

  return new TextDecoder().decode(bytes.subarray(0, encoded.written)).trim();
}
