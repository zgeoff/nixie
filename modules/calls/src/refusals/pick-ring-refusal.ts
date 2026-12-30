import type { CallRefusal } from './call-refusals.ts';

type RingRefusal = Extract<
  CallRefusal,
  { readonly kind: 'do-not-disturb' | 'call-running' | 'no-browser' }
>;

export interface RingFacts {
  readonly isDoNotDisturbOn: boolean;
  readonly isCallRunning: boolean;
  readonly browsers: number;
}

// The first reason that nixie may not ring the user now, or null.
export function pickRingRefusal(facts: RingFacts): RingRefusal | null {
  if (facts.isDoNotDisturbOn) {
    return { kind: 'do-not-disturb' };
  }

  if (facts.isCallRunning) {
    return { kind: 'call-running' };
  }

  if (facts.browsers === 0) {
    return { kind: 'no-browser' };
  }

  return null;
}
