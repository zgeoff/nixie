// The place of a time on a task's page, as a link names it.
export function toPlaceHash(atMs: number): string {
  return `at-${String(atMs)}`;
}
