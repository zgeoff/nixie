const STREAM_INFO_OFFSET = 8;

// The length of a FLAC file, from the sample rate and the sample count of its stream info block,
// which comes first. A file that leaves the count at 0 has no length to read.
export function parseFLACSeconds(bytes: Uint8Array): number | null {
  const isFlac =
    bytes.length >= STREAM_INFO_OFFSET + 18 &&
    bytes[0] === 0x66 &&
    bytes[1] === 0x4c &&
    bytes[2] === 0x61 &&
    bytes[3] === 0x43;

  if (!isFlac) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const at = STREAM_INFO_OFFSET + 10;

  // 20 bits of sample rate, 3 of channels, 5 of bits per sample, then 36 of sample count
  const sampleRate = (view.getUint32(at, false) >>> 12) & 0xf_ff_ff;
  const highBits = view.getUint8(at + 3) & 0x0f;
  const samples = highBits * 2 ** 32 + view.getUint32(at + 4, false);

  return sampleRate === 0 || samples === 0 ? null : samples / sampleRate;
}
