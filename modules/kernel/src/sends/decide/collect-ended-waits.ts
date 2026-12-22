export interface LiveSends {
  // The sends the store still holds to try or probe, held ones included.
  readonly open: ReadonlySet<string>;
  readonly running: ReadonlySet<string>;
}

// The sends that a wait is kept for and that need it no more. A stop, a forget or an answer ends a
// send outside the worker, which would otherwise keep its wait until a restart.
export function collectEndedWaits(waiting: Iterable<string>, live: LiveSends): string[] {
  return [...waiting].filter((sendID) => !live.open.has(sendID) && !live.running.has(sendID));
}
