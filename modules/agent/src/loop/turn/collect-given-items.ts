import type { LoopRecord } from '../state/types.ts';
import { collectCarriedContext } from './collect-carried-context.ts';

export function collectGivenItems(records: readonly LoopRecord[]): string[] {
  return collectCarriedContext(records).flatMap((record) => record.shownItems);
}
