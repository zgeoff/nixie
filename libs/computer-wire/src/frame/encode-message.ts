import type { FromGuest } from '../from-guest-message.ts';
import type { ToGuest } from '../to-guest-message.ts';

const encoder = new TextEncoder();

// A message as one frame, whose first byte is a brace.
export function encodeMessage(message: FromGuest | ToGuest): Uint8Array<ArrayBuffer> {
  return encoder.encode(JSON.stringify(message));
}
