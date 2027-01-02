import type { OutputOf } from '@heynixie/contract';
import type { InboxID } from '../../../system/types.ts';
import { PUBLIC_THREAD_TYPE } from '../constants.ts';

export type Hold = OutputOf<'kernel.status'>['holds'][number];

export interface HeldThread {
  readonly threadID: string;

  // the inbox of each agent of the thread, those that left included
  readonly inboxIDs: readonly InboxID[];
}

// The holds on the thread and on one agent of it alone, which an agent's own tool can place.
export function collectThreadHolds(holds: readonly Hold[], thread: HeldThread): readonly Hold[] {
  return holds.filter((hold) => {
    const subject = hold.subject;

    return (
      (subject.type === PUBLIC_THREAD_TYPE && subject.id === thread.threadID) ||
      (subject.type === 'threads.thread' && thread.inboxIDs.includes(subject.id))
    );
  });
}
