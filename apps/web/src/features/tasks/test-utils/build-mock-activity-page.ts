import type { OutputOf } from '@heynixie/contract';
import type { ActionRecord } from '../../../system/activity/types.ts';

// The one page of nixie's record of its actions that holds these.
export function buildMockActivityPage(
  records: readonly ActionRecord[],
): OutputOf<'kernel.activity'> {
  return {
    records: [...records],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  };
}
