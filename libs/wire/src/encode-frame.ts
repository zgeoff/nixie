import { FRAME_HEADER_BYTES } from './constants.ts';

export function encodeFrame(message: Uint8Array): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(FRAME_HEADER_BYTES + message.byteLength);

  new DataView(frame.buffer).setUint32(0, message.byteLength);

  frame.set(message, FRAME_HEADER_BYTES);

  return frame;
}
