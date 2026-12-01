// The 4 bytes of an unsigned 32-bit number, in the order a file format keeps them.
export function toUint32Bytes(value: number, isLittleEndian: boolean): number[] {
  const bytes = new Uint8Array(4);

  new DataView(bytes.buffer).setUint32(0, value, isLittleEndian);

  return [...bytes];
}
