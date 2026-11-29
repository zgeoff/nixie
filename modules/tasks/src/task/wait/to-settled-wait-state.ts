export type SettledOutcome = 'approved' | 'declined' | 'lapsed' | 'withdrawn';

export function toSettledWaitState(outcome: SettledOutcome): 'answered' | 'released' {
  return outcome === 'withdrawn' ? 'released' : 'answered';
}
