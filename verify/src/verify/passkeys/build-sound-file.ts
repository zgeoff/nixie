const RATE = 8000;
const HEADER_BYTES = 44;

// A WAV file of a low tone, mono at 8 kHz and 8 bits, as long as the seconds given.
export function buildSoundFile(seconds: number): Uint8Array<ArrayBuffer> {
  const samples = seconds * RATE;

  const bytes = new Uint8Array(HEADER_BYTES + samples);
  const view = new DataView(bytes.buffer);

  bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '));
  view.setUint32(4, HEADER_BYTES - 8 + samples, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  bytes.set(new TextEncoder().encode('data'), 36);
  view.setUint32(40, samples, true);

  for (let index = 0; index < samples; index += 1) {
    bytes[HEADER_BYTES + index] =
      128 + Math.round(60 * Math.sin((index / RATE) * 2 * Math.PI * 220));
  }

  return bytes;
}
