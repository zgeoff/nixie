// Text with one byte in each character, to join with a listed name.
export function toByteString(text: string): string {
  return Buffer.from(text).toString('latin1');
}
