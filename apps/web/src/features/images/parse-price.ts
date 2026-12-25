// The most that nixie takes for one picture.
const MOST_DOLLARS = 100;

// The price of one picture that a user typed, such as 0.04 or $0.04, or null for a text that is none.
export function parsePrice(text: string): number | null {
  const typed = /^\$?(?<amount>\d+(?:\.\d+)?)$/u.exec(text.trim())?.groups?.['amount'];
  const dollars = Number(typed);

  return typed === undefined || dollars <= 0 || dollars > MOST_DOLLARS ? null : dollars;
}
