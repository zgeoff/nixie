import type { SetWait } from './types.ts';
import type { WrittenWait } from './write-wait-set.ts';

// What a feature hears of a wait it set, whether one stood before or not.
export function toSetWait(set: WrittenWait): SetWait {
  return set.kind === 'refused' ? set : { kind: 'set', waitID: set.waitID, recent: set.recent };
}
