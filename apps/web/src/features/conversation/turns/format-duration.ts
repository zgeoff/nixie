// How long something took, such as: 12.3s, or 2m 5s.
export function formatDuration(durationMs: number): string {
  const seconds = Math.max(0, durationMs) / 1000;

  return seconds < 60
    ? `${seconds.toFixed(1)}s`
    : `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
}
