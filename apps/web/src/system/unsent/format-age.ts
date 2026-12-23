// How long ago you wrote a message, in the largest whole unit.
export function formatAge(writtenAtMs: number | null, nowMs: number): string {
  if (writtenAtMs === null) {
    return 'written earlier';
  }

  const minutes = Math.max(Math.floor((nowMs - writtenAtMs) / 60_000), 0);

  if (minutes < 60) {
    return `written ${String(minutes)} min ago`;
  }

  const hours = Math.floor(minutes / 60);

  return hours < 24
    ? `written ${String(hours)} h ago`
    : `written ${String(Math.floor(hours / 24))} d ago`;
}
