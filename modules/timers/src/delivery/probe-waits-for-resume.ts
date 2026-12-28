import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { TimersScope } from '../types.ts';

// Whether a time waits for the user to resume nixie: all of nixie is held, and the user let through
// none of the subjects the time serves. A hold on one of those subjects alone is for its feature to
// weigh.
export async function probeWaitsForResume(
  tx: ReadTx<TimersScope>,
  subjects: readonly SubjectRef[],
): Promise<boolean> {
  const everything = await tx.readCauseState([]);

  if (everything.held === null) {
    return false;
  }

  // Each on its own, because a hold on one subject hides that another was let through.
  for (const subject of subjects) {
    const own = await tx.readCauseState([subject]);

    if (own.held === null) {
      return false;
    }
  }

  return true;
}
