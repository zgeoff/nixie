// Where a UTC month such as 2026-12 starts, and where the next one does.
export function getMonthBounds(month: string): {
  readonly fromMs: number;
  readonly nextMs: number;
} {
  const start = new Date(`${month}-01T00:00:00.000Z`);

  return {
    fromMs: start.getTime(),
    nextMs: Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
  };
}
