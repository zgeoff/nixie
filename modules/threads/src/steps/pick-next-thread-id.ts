// The thread to step next of those ready, in the order given. A thread whose last step failed waits
// behind every other ready thread, and of those that failed, the one that failed longest ago goes
// first, so one faulty thread can't keep the others from their turn.
export function pickNextThreadID(
  ready: readonly string[],
  failed: ReadonlySet<string>,
): string | null {
  return (
    ready.find((threadID) => !failed.has(threadID)) ??
    [...failed].find((threadID) => ready.includes(threadID)) ??
    null
  );
}
