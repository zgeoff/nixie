// A new reminder or a reschedule must name a time after now. An existing reminder that is overdue
// after downtime or an import still delivers once; this check covers only new calls.
export function isInThePast(dueAtMs: number, nowMs: number): boolean {
  return dueAtMs <= nowMs;
}
