export interface Part {
  readonly fromSeconds: number | null;
  readonly toSeconds: number | null;
}

export type RangeRefusal =
  | { readonly kind: 'outside-file'; readonly durationMs: number }
  | { readonly kind: 'to-before-from' };

// Why a part of a file can't be listened to, or null. A length counts in whole seconds, rounded up as
// the file's marker shows it, so a part may end at the time the marker gives.
export function findRangeRefusal(part: Part, durationMs: number): RangeRefusal | null {
  const seconds = Math.ceil(durationMs / 1000);
  const from = part.fromSeconds ?? 0;

  if (from >= seconds || (part.toSeconds !== null && part.toSeconds > seconds)) {
    return { kind: 'outside-file', durationMs };
  }

  return part.toSeconds !== null && part.toSeconds <= from ? { kind: 'to-before-from' } : null;
}
