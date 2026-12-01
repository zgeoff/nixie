import { toASCIIBytes } from './to-ascii-bytes';
import { toUint32Bytes } from './to-uint32-bytes';

const byteRate = 16_000;

// A mono WAV file of silence at 8 kHz and 16 bits, as long as the seconds given.
export function buildWAVBytes(seconds: number): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(seconds * byteRate);

  return Uint8Array.from([
    ...toASCIIBytes('RIFF'),
    ...toUint32Bytes(36 + data.length, true),
    ...toASCIIBytes('WAVE'),
    ...toASCIIBytes('fmt '),
    ...toUint32Bytes(16, true),
    1,
    0,
    1,
    0,
    ...toUint32Bytes(8000, true),
    ...toUint32Bytes(byteRate, true),
    2,
    0,
    16,
    0,
    ...toASCIIBytes('data'),
    ...toUint32Bytes(data.length, true),
    ...data,
  ]);
}
