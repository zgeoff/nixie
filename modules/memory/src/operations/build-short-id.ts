const letters = 'abcdefghijklmnopqrstuvwxyz';
const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';

// A 10-character ID that starts with a letter, read from the hex of the item's UUID from the given
// offset, so a collision moves to another stretch of the same UUID.
export function buildShortID(itemID: string, offset: number): string {
  const hex = itemID
    .replaceAll('-', '')
    .repeat(2)
    .slice(offset, offset + 16);

  let rest = BigInt(`0x${hex}`);
  let shortID = letters.charAt(Number(rest % 26n));

  rest /= 26n;

  while (shortID.length < 10) {
    shortID += alphabet.charAt(Number(rest % 36n));
    rest /= 36n;
  }

  return shortID;
}
