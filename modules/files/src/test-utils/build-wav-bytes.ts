import { toASCIIBytes } from './to-ascii-bytes.ts';
import { toUint32Bytes } from './to-uint32-bytes.ts';

const BYTE_RATE = 16_000;

// A mono WAV file of silence at 8 kHz and 16 bits, as long as the seconds given.
export function buildWAVBytes(seconds: number): Uint8Array<ArrayBuffer> {
  const bytes = seconds * BYTE_RATE;

  const header = Uint8Array.from([
    ...toASCIIBytes('RIFF'),
    ...toUint32Bytes(36 + bytes, true),
    ...toASCIIBytes('WAVE'),
    ...toASCIIBytes('fmt '),
    ...toUint32Bytes(16, true),
    1,
    0,
    1,
    0,
    ...toUint32Bytes(8000, true),
    ...toUint32Bytes(BYTE_RATE, true),
    2,
    0,
    16,
    0,
    ...toASCIIBytes('data'),
    ...toUint32Bytes(bytes, true),
  ]);

  const wav = new Uint8Array(header.length + bytes);

  wav.set(header);

  return wav;
}
