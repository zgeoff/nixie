// A copy of the bytes with the last bit flipped, as a bad sector would leave them.
export function flipLastBit(bytes: Uint8Array): Uint8Array {
  const flipped = Uint8Array.from(bytes);

  flipped[flipped.length - 1] = (flipped.at(-1) ?? 0) ^ 1;

  return flipped;
}
