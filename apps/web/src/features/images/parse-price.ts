// The most that nixie takes for one picture.
const MOST_DOLLARS = 100;

// The price of one picture that a user typed, such as 0.04 or $0.04. It is null for an empty field,
// which is an unknown price, and undefined for a text that is no price.
export function parsePrice(text: string): number | null | undefined {
  const written = text.trim();

  if (written === '') {
    return null;
  }

  const typed = /^\$?(?<amount>\d+(?:\.\d+)?)$/u.exec(written)?.groups?.['amount'];
  const dollars = Number(typed);

  return typed === undefined || dollars <= 0 || dollars > MOST_DOLLARS ? undefined : dollars;
}
