import { EVERYTHING } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';

// Whether a hold keeps a thread from its next step, from the subject that the kernel reads as
// holding the thread's cause. A runner that runs while held goes on through a pause of all of nixie
// alone, and the kernel reads a hold on a subject of the cause ahead of that pause.
export function isCauseHeld(held: SubjectRef | null, runsWhileHeld: boolean): boolean {
  if (held === null) {
    return false;
  }

  return !runsWhileHeld || held.type !== EVERYTHING.type;
}
