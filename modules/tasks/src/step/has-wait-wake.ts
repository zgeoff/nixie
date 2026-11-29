export interface WaitWakeFacts {
  // the waits that the step lists, as each opens, with the record that closed it
  readonly listed: readonly {
    readonly state: 'open' | 'answered' | 'released';
    readonly wakes: boolean;
    readonly closedSequence: number | null;
  }[];

  // the records that woke a wait of the task while the step ran
  readonly wokeSince: readonly number[];

  // the records that the step read
  readonly acknowledged: readonly number[];
}

// A waking close wakes the task that commits `wait`, whether it came before the wait opened or while
// the step ran, unless the step read the record that closed it.
export function hasWaitWake(facts: WaitWakeFacts): boolean {
  const read = new Set(facts.acknowledged);

  const listedWakes = facts.listed.filter(
    (wait) =>
      wait.state !== 'open' &&
      wait.wakes &&
      (wait.closedSequence === null || !read.has(wait.closedSequence)),
  );

  return listedWakes.length > 0 || facts.wokeSince.some((sequence) => !read.has(sequence));
}
