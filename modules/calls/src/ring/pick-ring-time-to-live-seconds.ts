import type { CallState } from '../types';

export interface RingSendFacts {
  // the state of the call just before the push sends
  readonly state: CallState;
  readonly isDoNotDisturbOn: boolean;

  // the time the ring has left before it ends as missed
  readonly leftMs: number;
}

// How long a push service keeps the ring's push, in whole seconds of the time the ring has left, or
// null when the push must send nothing: do not disturb is on, or the call no longer rings, or its
// time is up.
export function pickRingTimeToLiveSeconds(facts: RingSendFacts): number | null {
  if (facts.isDoNotDisturbOn || facts.state !== 'ringing' || facts.leftMs === 0) {
    return null;
  }

  return Math.ceil(facts.leftMs / 1000);
}
