// The bounds of a length, a count or a number in words, or null when nothing bounds it. The
// safe-integer limits that zod adds are no bound of the schema's own.
export function formatRange(minimum: unknown, maximum: unknown): string | null {
  const least = pickBound(minimum);
  const most = pickBound(maximum);

  if (least !== null && most !== null) {
    return least === most ? least : `${least} to ${most}`;
  }

  if (least !== null) {
    return `${least} or more`;
  }

  return most === null ? null : `up to ${most}`;
}

function pickBound(bound: unknown): string | null {
  return typeof bound === 'number' && Math.abs(bound) !== Number.MAX_SAFE_INTEGER
    ? String(bound)
    : null;
}
