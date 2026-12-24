const DAY_MS = 24 * 60 * 60_000;

// The date some days after another, both such as 2026-11-04.
export function addDays(date: string, days: number): string {
  const atMs = Date.parse(`${date}T00:00:00Z`) + days * DAY_MS;

  return new Date(atMs).toISOString().slice(0, 'YYYY-MM-DD'.length);
}
