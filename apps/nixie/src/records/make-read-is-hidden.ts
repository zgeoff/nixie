import type { Actor, SubjectRef, WiredRead } from '@heynixie/kernel';

type ReadIsHidden = (
  wired: WiredRead,
  actor: Pick<Actor, 'id'>,
  subject: SubjectRef,
) => Promise<boolean>;

// Whether a record of any feature is out of an actor's reach. Each feature answers for its own
// records, and false for any other.
export function makeReadIsHidden(features: readonly ReadIsHidden[]): ReadIsHidden {
  return async (wired, actor, subject) => {
    for (const readIsHidden of features) {
      const isHidden = await readIsHidden(wired, actor, subject);

      if (isHidden) {
        return true;
      }
    }

    return false;
  };
}
