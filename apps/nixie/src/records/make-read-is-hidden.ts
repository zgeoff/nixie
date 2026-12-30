import type { Actor, SubjectRef, WiredRead } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '@heynixie/memory';

type ReadIsHidden = (
  wired: WiredRead,
  actor: Pick<Actor, 'id'>,
  subject: SubjectRef,
) => Promise<boolean>;

export interface HiddenNeeds {
  readonly readHasMemory: (wired: WiredRead, actor: Pick<Actor, 'id'>) => Promise<boolean>;

  // Each answers for the records of its own feature, and false for any other.
  readonly features: readonly ReadIsHidden[];
}

// Whether a record of any feature is out of an actor's reach. An agent with memory off reaches no
// memory at all.
export function makeReadIsHidden(needs: HiddenNeeds): ReadIsHidden {
  return async (wired, actor, subject) => {
    if (subject.type === MEMORY_ITEM_TYPE) {
      const hasMemory = await needs.readHasMemory(wired, actor);

      if (!hasMemory) {
        return true;
      }
    }

    for (const readIsHidden of needs.features) {
      const isHidden = await readIsHidden(wired, actor, subject);

      if (isHidden) {
        return true;
      }
    }

    return false;
  };
}
