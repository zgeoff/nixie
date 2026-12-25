// The first byte of a frame that holds bytes of the screen's own protocol.
export const SCREEN_BYTE = 0;

export function encodeScreenBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(bytes.length + 1);

  frame[0] = SCREEN_BYTE;

  frame.set(bytes, 1);

  return frame;
}
