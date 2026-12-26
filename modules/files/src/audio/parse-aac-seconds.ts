const SAMPLES_PER_FRAME = 1024;

// The length of an AAC file in ADTS frames, found by walking the frames from the first one.
export function parseAACSeconds(bytes: Uint8Array, start: number): number | null {
  let at = start;
  let frames = 0;
  let sampleRate: number | undefined;

  for (;;) {
    const frame = parseFrame(bytes, at);

    if (frame === null) {
      break;
    }

    sampleRate ??= frame.sampleRate;
    frames += 1;
    at += frame.bytes;
  }

  return frames < 2 || sampleRate === undefined ? null : (frames * SAMPLES_PER_FRAME) / sampleRate;
}

interface AdtsFrame {
  readonly sampleRate: number;
  readonly bytes: number;
}

const SAMPLE_RATES = [
  96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8000,
  7350,
];

function parseFrame(bytes: Uint8Array, at: number): AdtsFrame | null {
  if (at + 7 > bytes.length) {
    return null;
  }

  const second = bytes[at + 1] ?? 0;
  const third = bytes[at + 2] ?? 0;

  // 12 bits of sync, then the layer, which is always 00
  if (bytes[at] !== 0xff || (second & 0xf6) !== 0xf0) {
    return null;
  }

  const sampleRate = SAMPLE_RATES[(third >> 2) & 0xf];

  const length =
    (((bytes[at + 3] ?? 0) & 3) << 11) | ((bytes[at + 4] ?? 0) << 3) | ((bytes[at + 5] ?? 0) >> 5);

  return sampleRate === undefined || length < 7 ? null : { sampleRate, bytes: length };
}
