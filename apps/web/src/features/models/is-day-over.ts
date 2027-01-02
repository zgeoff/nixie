// Whether a key's last day is before today. nixie counts the day in UTC, and so does this.
export function isDayOver(lastDay: string, nowMs: number): boolean {
  return lastDay !== '' && lastDay < new Date(nowMs).toISOString().slice(0, 10);
}
