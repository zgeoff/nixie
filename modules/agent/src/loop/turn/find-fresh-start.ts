import type { LoopRecord } from '../state/types.ts';

// The fresh start that a current transcript opens with, or undefined when it has none.
export function findFreshStart(records: readonly LoopRecord[]): LoopRecord | undefined {
  const [first] = records;

  return first?.kind === 'cleared' && first.reason === 'fresh' ? first : undefined;
}
