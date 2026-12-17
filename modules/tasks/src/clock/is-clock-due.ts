// Due once the thread has sat idle for the whole wait.
export function isClockDue(idleSinceMs: number, nowMs: number, wakeAfterMs: number): boolean {
  return nowMs - idleSinceMs >= wakeAfterMs;
}
