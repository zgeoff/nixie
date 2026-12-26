// The dollars you typed, such as 0.009 or $0.009, or null for a text that is no amount above 0.
export function parsePrice(text: string): number | null {
  const typed = /^\$?(?<amount>\d+(?:\.\d+)?)$/u.exec(text.trim())?.groups?.['amount'];
  const dollars = Number(typed);

  return typed === undefined || dollars === 0 ? null : dollars;
}
