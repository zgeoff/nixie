const EXPIRY = /^(?<month>0?[1-9]|1[0-2])\s*\/\s*(?<year>\d{2}|[1-9]\d{3})$/u;

export interface CardExpiry {
  // the first moment after the card's month, in UTC
  readonly endsAtMs: number;
}

// The end of the month that an expiry names, such as 04/31 or 04/2031, or null for any other text.
export function parseCardExpiry(text: string): CardExpiry | null {
  const groups = EXPIRY.exec(text.trim())?.groups;

  if (groups === undefined) {
    return null;
  }

  const written = groups['year'] ?? '';
  const year = written.length === 2 ? 2000 + Number(written) : Number(written);

  return { endsAtMs: Date.UTC(year, Number(groups['month'])) };
}
