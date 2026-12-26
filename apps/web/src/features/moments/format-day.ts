// A day as this browser writes it, such as 4 Oct 2026.
export function formatDay(atMs: number): string {
  return new Date(atMs).toLocaleDateString(undefined, { dateStyle: 'medium' });
}
