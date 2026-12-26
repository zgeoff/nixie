const RATE = 24_000;
const HIGHEST = 6000;

// A plain tone of 220 Hz as 24 kHz, mono, 16-bit sound.
export function buildToneBytes(durationMs: number): Uint8Array {
  const samples = new Int16Array(Math.round((RATE * durationMs) / 1000));

  for (const index of samples.keys()) {
    samples[index] = Math.round(HIGHEST * Math.sin((2 * Math.PI * 220 * index) / RATE));
  }

  return new Uint8Array(samples.buffer);
}
