import type { SubjectRef } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import { collectCarriedContext } from './collect-carried-context.ts';

export interface GivenContext {
  readonly given: readonly SubjectRef[];
  readonly givenItems: readonly string[];
}

// The sources and shown items of the context the model's next request carries, so a source sends again
// only what a compaction, a renewal or a forget took out.
export function collectGivenSources(records: readonly LoopRecord[]): GivenContext {
  const carried = collectCarriedContext(records);

  return {
    given: carried.flatMap((record) => record.sources),
    givenItems: carried.flatMap((record) => record.shownItems),
  };
}
