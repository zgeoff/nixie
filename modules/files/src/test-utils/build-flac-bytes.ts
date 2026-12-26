import { toASCIIBytes } from './to-ascii-bytes.ts';
import { toUint32Bytes } from './to-uint32-bytes.ts';

export interface FLACOptions {
  readonly sampleRate: number;
  readonly samples: number;
}

// A FLAC file that holds only its stream info block, which gives the sample rate and the sample
// count.
export function buildFLACBytes(options: FLACOptions): Uint8Array<ArrayBuffer> {
  // 20 bits of sample rate, 3 of channels less 1, 5 of bits per sample less 1, 36 of samples
  const rateAndShape = options.sampleRate * 2 ** 12 + (1 << 9) + (15 << 4);
  const highSampleBits = Math.floor(options.samples / 2 ** 32);

  return Uint8Array.from([
    ...toASCIIBytes('fLaC'),
    0x80,
    0,
    0,
    34,
    0,
    16,
    0,
    16,
    ...Array.from({ length: 6 }, () => 0),
    ...toUint32Bytes(rateAndShape + highSampleBits, false),
    ...toUint32Bytes(options.samples % 2 ** 32, false),
    ...Array.from({ length: 16 }, () => 0),
  ]);
}
