import type { StoreHold } from '@heynixie/kernel';
import { THREADS_SERVICE, THREAD_SUBJECT_TYPE } from '../constants.ts';

// Whether a hold keeps the thread from its next step. The kernel shows the service the holds on all
// of nixie and those on its own subjects, so a hold outside threads is one on all of nixie.
export function isThreadHeld(holds: readonly StoreHold[], threadID: string): boolean {
  return holds.some(
    (hold) =>
      !hold.subject.type.startsWith(`${THREADS_SERVICE}.`) ||
      (hold.subject.type === THREAD_SUBJECT_TYPE && hold.subject.id === threadID),
  );
}
