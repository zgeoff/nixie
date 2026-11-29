export interface WaitWakeFacts {
  // the waits that the step lists, as each opens
  readonly listed: readonly {
    readonly state: 'open' | 'answered' | 'released';
    readonly wakes: boolean;
  }[];

  // the count of waits that a waking record closed while the step ran, other than one the step read
  readonly wokeSince: number;
}

// A waking close wakes the task that commits `wait`, whether it came before the wait opened or while
// the step ran.
export function hasWaitWake(facts: WaitWakeFacts): boolean {
  return facts.wokeSince > 0 || facts.listed.some((wait) => wait.state !== 'open' && wait.wakes);
}
