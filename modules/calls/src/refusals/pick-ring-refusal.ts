import type { CallRefusal } from './call-refusals.ts';

type RingRefusal = Extract<
  CallRefusal,
  { readonly kind: 'do-not-disturb' | 'quiet-hours' | 'call-running' | 'no-browser' | 'too-many' }
>;

export interface RingFacts {
  readonly isDoNotDisturbOn: boolean;

  // The ring falls in the quiet hours, and the settings let none through them.
  readonly isQuiet: boolean;
  readonly isCallRunning: boolean;
  readonly browsers: number;

  // How often nixie rang in the last hour, and the most it may.
  readonly recentRings: number;
  readonly ringsPerHour: number;
}

// The first reason that nixie may not ring the user now, or null.
export function pickRingRefusal(facts: RingFacts): RingRefusal | null {
  if (facts.isDoNotDisturbOn) {
    return { kind: 'do-not-disturb' };
  }

  if (facts.isQuiet) {
    return { kind: 'quiet-hours' };
  }

  if (facts.isCallRunning) {
    return { kind: 'call-running' };
  }

  if (facts.browsers === 0) {
    return { kind: 'no-browser' };
  }

  return facts.recentRings >= facts.ringsPerHour
    ? { kind: 'too-many', most: facts.ringsPerHour }
    : null;
}
