import { collectThreadHolds } from './collect-thread-holds.ts';
import type { HeldThread, Hold } from './collect-thread-holds.ts';

export interface StandingHold {
  readonly on: 'thread' | 'nixie';
  readonly sinceMs: number;
}

// The hold that the thread's own buttons can end, its own before a pause of all of nixie. The
// hold of a restored store lets nothing through, whatever pause stands beside it, so only the banner
// above the page ends that one.
export function pickStandingHold(holds: readonly Hold[], thread: HeldThread): StandingHold | null {
  const [own] = collectThreadHolds(holds, thread);

  if (own !== undefined) {
    return { on: 'thread', sinceMs: own.sinceMs };
  }

  const onEverything = holds.filter((hold) => hold.subject.type === 'kernel.everything');
  const isRestored = onEverything.some((hold) => hold.reason === 'kernel.restored');
  const pause = onEverything.find((hold) => hold.reason === 'kernel.paused');

  return pause === undefined || isRestored ? null : { on: 'nixie', sinceMs: pause.sinceMs };
}
