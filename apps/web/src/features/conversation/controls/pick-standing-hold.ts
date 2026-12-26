import type { OutputOf } from '@heynixie/contract';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';

type Hold = OutputOf<'kernel.status'>['holds'][number];

export interface StandingHold {
  readonly on: 'conversation' | 'nixie';
  readonly sinceMs: number;
}

// The hold that keeps the conversation waiting, its own before a pause of all of nixie. The hold of a
// restored store lets nothing through, so only the banner above the page ends it.
export function pickStandingHold(holds: readonly Hold[]): StandingHold | null {
  const own = holds.find(
    (hold) => hold.subject.type === 'threads.thread' && hold.subject.id === CONVERSATION_THREAD_ID,
  );

  if (own !== undefined) {
    return { on: 'conversation', sinceMs: own.sinceMs };
  }

  const pause = holds.find(
    (hold) => hold.subject.type === 'kernel.everything' && hold.reason === 'kernel.paused',
  );

  return pause === undefined ? null : { on: 'nixie', sinceMs: pause.sinceMs };
}
