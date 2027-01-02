import type { LoopRecord } from '../state/types.ts';

// A summary is an answer too, so what came before one counts for nothing.
export function dropSummarized(sinceMessage: readonly LoopRecord[]): readonly LoopRecord[] {
  const summarizedAt = sinceMessage.findLastIndex((record) => record.kind === 'compacted');

  return sinceMessage.slice(summarizedAt + 1);
}
