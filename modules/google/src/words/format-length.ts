const UNITS = [
  { name: 'day', lengthMs: 24 * 60 * 60_000 },
  { name: 'hour', lengthMs: 60 * 60_000 },
  { name: 'minute', lengthMs: 60_000 },
  { name: 'second', lengthMs: 1000 },
] as const;

// A length in the largest unit that fits it whole, such as 7 days or 90 minutes.
export function formatLength(lengthMs: number): string {
  const unit = UNITS.find((one) => lengthMs % one.lengthMs === 0) ?? UNITS[3];
  const count = Math.round(lengthMs / unit.lengthMs);

  return `${String(count)} ${unit.name}${count === 1 ? '' : 's'}`;
}
