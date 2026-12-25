import type { z } from 'zod';
import { SCREEN_BYTE } from './encode-screen-bytes.ts';

const decoder = new TextDecoder();

export type ParsedFrame<Message> =
  | { readonly kind: 'screen'; readonly bytes: Uint8Array }
  | { readonly kind: 'message'; readonly message: Message };

// Throws on a frame that the schema doesn't take.
export function parseFrame<Message>(
  frame: Uint8Array,
  schema: z.ZodType<Message>,
): ParsedFrame<Message> {
  return frame[0] === SCREEN_BYTE
    ? { kind: 'screen', bytes: frame.subarray(1) }
    : { kind: 'message', message: schema.parse(JSON.parse(decoder.decode(frame))) };
}
