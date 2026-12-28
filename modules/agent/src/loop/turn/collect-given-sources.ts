import type { LoopRecord } from '../state/types.ts';
import { collectCarriedContext } from './collect-carried-context.ts';

export interface GivenContext {
  readonly givenItems: readonly string[];
}

export function collectGivenSources(records: readonly LoopRecord[]): GivenContext {
  const carried = collectCarriedContext(records);

  return {
    givenItems: carried.flatMap((record) => record.shownItems),
  };
}
