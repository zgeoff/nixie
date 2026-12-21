const FRAME_BYTES = 200;

// An AAC file of the given count of ADTS frames at 44.1 kHz, each 200 bytes of silence.
export function buildADTSBytes(frames: number): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(FRAME_BYTES);

  // MPEG-4, no CRC, AAC LC, 44.1 kHz, stereo, and a frame length of 200
  frame.set([0xff, 0xf1, 0x50, 0x80, 25, 0x1f, 0xfc]);

  return Uint8Array.from(
    { length: frames * FRAME_BYTES },
    (_, index) => frame[index % FRAME_BYTES] ?? 0,
  );
}
