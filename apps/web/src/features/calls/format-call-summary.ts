import { formatCallEnd } from './format-call-end.ts';
import type { ListedCall } from './types.ts';

// Who started a past call, how long it was and how it ended.
export function formatCallSummary(
  call: Pick<ListedCall, 'startedBy' | 'minutes' | 'endedBy'>,
): string {
  const starter = call.startedBy === 'user' ? 'You called' : 'nixie called';
  const minutes = call.minutes === 1 ? '1 minute' : `${String(call.minutes)} minutes`;

  return `${starter}${call.minutes === 0 ? '' : ` · ${minutes}`} · ${formatCallEnd(call.endedBy)}`;
}
