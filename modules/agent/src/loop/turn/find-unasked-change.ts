import type { LoopRecord } from '../state/types.ts';

// The request whose answer's tools changed something that no context source was asked about yet, or null.
// Only the newest answer's can be, since each is asked about before the next request.
export function findUnaskedChange(turn: readonly LoopRecord[]): string | null {
  const index = turn.findLastIndex((record) => record.kind === 'message');
  const answer = turn[index];

  if (answer?.kind !== 'message') {
    return null;
  }

  const later = turn.slice(index + 1);
  const hasChanged = later.some((record) => record.kind === 'tool-use-ended' && record.hasChanged);

  const isAsked = later.some(
    (record) => record.kind === 'context' && record.afterRequestID === answer.requestID,
  );

  return hasChanged && !isAsked ? answer.requestID : null;
}
