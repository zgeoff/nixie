export interface WaitWakeFacts {
  // the states of the waits that the step lists, as each opens
  readonly listed: readonly {
    readonly state: 'open' | 'answered' | 'released';
    readonly wakes: boolean;
  }[];

  // the waits that a waking record closed while the step ran, other than one the step read
  readonly closedSince: readonly { readonly state: 'answered' | 'released' }[];

  // true when the task has an open wait on a reply or on a proposal of an earlier step
  readonly hasOpenWait: boolean;
}

// A closed wait wakes the task that commits `wait`: an answer always, and a release only when the
// task is left with no open wait.
export function hasWaitWake(facts: WaitWakeFacts): boolean {
  const closed = [
    ...facts.listed.filter((wait) => wait.state !== 'open' && wait.wakes),
    ...facts.closedSince,
  ];

  const isLeftOpen = facts.hasOpenWait || facts.listed.some((wait) => wait.state === 'open');

  return closed.some((wait) => wait.state === 'answered') || (closed.length > 0 && !isLeftOpen);
}
