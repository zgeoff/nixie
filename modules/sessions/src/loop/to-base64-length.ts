// The length of the bytes in padded base64, which a request carries and an image limit counts.
export function toBase64Length(byteLength: number): number {
  return Math.ceil(byteLength / 3) * 4;
}
