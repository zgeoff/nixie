// The bytes of a string that holds one byte in each character.
export function toBytes(byteString: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(byteString, 'latin1'));
}
