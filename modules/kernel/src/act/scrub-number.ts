// A whole number long enough to be a secret, such as a card's number, becomes its scrubbed text. A
// shorter one, or a fraction, stays, because a card's 3-digit code would match an ordinary count.
export function scrubNumber(value: number, scrubText: (text: string) => string): number | string {
  const text = String(value);

  if (!/^-?\d{8,}$/u.test(text)) {
    return value;
  }

  const scrubbed = scrubText(text);

  return scrubbed === text ? value : scrubbed;
}
