// Due once the thread has sat idle for the whole wait.
export function isHeartbeatDue(idleSinceMs: number, nowMs: number, afterMs: number): boolean {
  return nowMs - idleSinceMs >= afterMs;
}
