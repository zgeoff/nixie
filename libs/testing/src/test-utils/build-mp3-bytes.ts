const frameBytes = 417;
const frameSamples = 1152;
const sampleRate = 44_100;

// A constant bitrate MP3 of stereo silence at 128 kbit/s and 44.1 kHz, as long as the frames
// that fit in the given seconds. Each frame holds a valid header and zeros, which no decoder
// plays as sound but a parser of frame headers reads in full.
export function buildMP3Bytes(seconds: number): Uint8Array<ArrayBuffer> {
  const frames = Math.max(Math.round((seconds * sampleRate) / frameSamples), 2);

  const bytes = new Uint8Array(frames * frameBytes);

  for (let frame = 0; frame < frames; frame += 1) {
    bytes.set([0xff, 0xfb, 0x90, 0x00], frame * frameBytes);
  }

  return bytes;
}
