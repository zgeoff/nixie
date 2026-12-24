const MOST_DOLLARS = 1_000_000;

// The dollars a user typed, such as 12.50 or $12.50, or null for a text that is no such amount.
export function parseDollars(text: string): number | null {
  const typed = /^\$?(?<amount>\d+(?:\.\d+)?)$/u.exec(text.trim())?.groups?.['amount'];
  const dollars = Number(typed);

  return typed === undefined || dollars > MOST_DOLLARS ? null : dollars;
}
