import type { ThreadToolUse } from '@heynixie/agent';
import type { WorkingLineOptions } from './types.ts';

// nixie knows a secret that a call was given only once the call has kept it.
const WORDED_OUTCOMES: ReadonlySet<ThreadToolUse['outcome']> = new Set(['done', 'sending', 'sent']);

// The calls as the model reads them, one a line. The words come with known secrets already cut, so
// a cut here never leaves a part of one. A call that gave nothing back may hold a secret that nothing
// marks, so it shows its name and how it ended.
export function formatCalls(
  calls: readonly Pick<ThreadToolUse, 'name' | 'input' | 'outcome' | 'result'>[],
  pickRunningInput: WorkingLineOptions['pickRunningInput'],
): string {
  return calls
    .map((call) => {
      if (call.outcome === null) {
        const input = call.input === null ? null : pickRunningInput(call.name, call.input);

        return `${call.name} ${cutBytes(input ?? '')}`.trim();
      }

      if (!WORDED_OUTCOMES.has(call.outcome)) {
        return `${call.name} ${call.outcome}`;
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
