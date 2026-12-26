import { z } from 'zod';
import { TAP_LIMITS } from '../constants.ts';

const nixie = z.literal(true);
const handler = z.enum(['onInputsChanged', 'onMessage', 'onData']);

const frameMessage = z.discriminatedUnion('type', [
  z.object({ nixie, type: z.literal('ready') }),
  z.object({ nixie, type: z.literal('touch') }),
  z.object({
    nixie,
    type: z.literal('status'),
    inputKey: z.string().max(64),
    handlers: z.array(handler).max(3),
  }),
  z.object({ nixie, type: z.literal('data'), id: z.int(), url: z.string().min(1).max(2000) }),
  z.object({ nixie, type: z.literal('error'), message: z.string() }),
  z.object({
    nixie,
    type: z.literal('event'),
    name: z.string().min(1).max(TAP_LIMITS.nameChars),
    data: z.json().optional(),
    wake: z.boolean(),
  }),
]);

export type FrameMessage = z.infer<typeof frameMessage>;

export type ParsedFrameMessage =
  | { readonly kind: 'message'; readonly message: FrameMessage }

  // Goes to the page's errors, so the assistant learns why nothing arrived.
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'ignored' };

const anyEvent = z.object({ nixie, type: z.literal('event') });

// What the wrapper of a page posted to the page around its frame.
export function parseFrameMessage(raw: unknown): ParsedFrameMessage {
  const parsed = frameMessage.safeParse(raw);

  if (!parsed.success) {
    return anyEvent.safeParse(raw).success
      ? { kind: 'refused', reason: 'nixie.send needs a name of 1 to 64 characters and JSON data' }
      : { kind: 'ignored' };
  }

  const message = parsed.data;

  return message.type === 'event' && countBytes(message.data) > TAP_LIMITS.dataBytes
    ? { kind: 'refused', reason: 'nixie.send data is over 2 KiB' }
    : { kind: 'message', message };
}

function countBytes(data: unknown): number {
  return data === undefined ? 0 : new TextEncoder().encode(JSON.stringify(data)).byteLength;
}
