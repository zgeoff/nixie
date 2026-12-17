import type { SubjectRef } from '../core-tier/types.ts';

export interface CauseGrants {
  readonly add: (cause: readonly SubjectRef[]) => void;
  readonly readCount: (subject: SubjectRef) => number;
}

// How many capabilities this host granted in each cause, so stopping a cause can say how many it
// revoked. It is held in memory: a restart grants every capability again.
export function createCauseGrants(): CauseGrants {
  const counts = new Map<string, number>();

  return {
    add: (cause) => {
      for (const subject of cause) {
        const key = `${subject.type}/${subject.id}`;

        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    },
    readCount: (subject) => counts.get(`${subject.type}/${subject.id}`) ?? 0,
  };
}
