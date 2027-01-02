import type { OutputOf } from '@heynixie/contract';
import { collectHoldSubjects } from './collect-hold-subjects.ts';

type Hold = OutputOf<'kernel.status'>['holds'][number];

export interface StandingHold {
  readonly on: 'thread' | 'nixie';
  readonly sinceMs: number;
}

// The hold that the thread's own buttons can end, its own before a pause of all of nixie. The
// hold of a restored store lets nothing through, whatever pause stands beside it, so only the banner
// above the page ends that one.
export function pickStandingHold(holds: readonly Hold[], threadID: string): StandingHold | null {
  const subjects = collectHoldSubjects(threadID);

  const own = holds.find((hold) =>
    subjects.some(
      (subject) => subject.type === hold.subject.type && subject.id === hold.subject.id,
    ),
  );

  if (own !== undefined) {
    return { on: 'thread', sinceMs: own.sinceMs };
  }

  const onEverything = holds.filter((hold) => hold.subject.type === 'kernel.everything');
  const isRestored = onEverything.some((hold) => hold.reason === 'kernel.restored');
  const pause = onEverything.find((hold) => hold.reason === 'kernel.paused');

  return pause === undefined || isRestored ? null : { on: 'nixie', sinceMs: pause.sinceMs };
}
