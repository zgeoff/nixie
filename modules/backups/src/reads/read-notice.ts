import type { ReadTx } from '@heynixie/kernel';
import { readCopyTakenAtMs } from '../state/read-copy-taken-at-ms.ts';
import { readFirstFailedCheck } from '../state/read-first-failed-check.ts';
import { readSet } from '../state/read-set.ts';
import type { BackupsScope } from '../types.ts';
import { pickNotice } from './pick-notice.ts';
import type { PickedNotice } from './pick-notice.ts';

export interface NoticeOptions {
  readonly everyMs: number;
  readonly startedAtMs: number;
}

// What is wrong with the backups now. The page, the assistant and the notifications all read it here,
// so they never disagree.
export async function readNotice(
  tx: Pick<ReadTx<BackupsScope>, 'db' | 'nowMs' | 'readHolds' | 'readPastHolds'>,
  options: NoticeOptions,
): Promise<PickedNotice> {
  const lastPublished = await readSet(tx, { states: ['published'], order: 'newest' });

  const above = lastPublished?.set ?? 0;

  return pickNotice({
    ...options,
    nowMs: tx.nowMs,
    lastPublished,
    firstFailed: await readSet(tx, {
      states: ['failed'],
      order: 'oldest',
      above,
      receivedAfterMs: await readCopyTakenAtMs(tx),
    }),
    firstUnanswered: await readSet(tx, {
      states: ['staged', 'withdrawn'],
      order: 'oldest',
      above,
    }),
    firstFailedCheck: await readFirstFailedCheck(tx),
  });
}
