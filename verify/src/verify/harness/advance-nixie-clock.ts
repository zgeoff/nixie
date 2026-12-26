interface NixieClockState {
  readonly child: { readonly send: (skipMs: number) => unknown } | null;
  skippedMs: number;
}

// Moves the clock of the nixie that runs, and keeps how far it moved for the next start. The send
// comes first, because a nixie that has exited refuses it, and a move that failed must not reach
// the next start.
export function advanceNixieClock(running: NixieClockState, skipMs: number): void {
  running.child?.send(skipMs);
  running.skippedMs += skipMs;
}
