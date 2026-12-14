import {
  isJSONWithin,
  pageDataSchema,
  pageEventDataLimitBytes,
  pageEventNameLimit,
  pageStatusSchema,
} from '@heynixie/contract';
import type { PageData } from '@heynixie/contract';
import { z } from 'zod';

const frameMessageSchema = z.discriminatedUnion('type', [
  z.object({ nixie: z.literal(true), type: z.literal('ready') }),
  z.object({ nixie: z.literal(true), type: z.literal('touch') }),
  pageStatusSchema.extend({ nixie: z.literal(true), type: z.literal('status') }),
  z.object({
    nixie: z.literal(true),
    type: z.literal('data'),
    id: z.int(),
    url: z.string().min(1).max(2000),
  }),
  z.object({ nixie: z.literal(true), type: z.literal('error'), message: z.string() }),
  z.object({
    nixie: z.literal(true),
    type: z.literal('event'),
    name: z.string().min(1).max(pageEventNameLimit),
    data: pageDataSchema.optional(),
    wake: z.boolean(),
  }),
]);

type FrameMessage =
  | { readonly type: 'ready' }
  | { readonly type: 'touch' }
  | ({ readonly type: 'status' } & z.output<typeof pageStatusSchema>)
  | { readonly type: 'data'; readonly id: number; readonly url: string }
  | { readonly type: 'error'; readonly message: string }
  | {
      readonly type: 'event';
      readonly name: string;
      readonly data: PageData | undefined;
      readonly wake: boolean;
    };

export type ParsedFrameMessage =
  | { readonly status: 'message'; readonly message: FrameMessage }
  | { readonly status: 'refused'; readonly reason: string }
  | { readonly status: 'ignored' };

// What a page's bridge posted to the device page. A value that is no bridge message is ignored, and
// an event that breaks the bridge's own limits is refused with a reason that the page's errors
// show, so the assistant learns why nothing arrived.
export function parseFrameMessage(raw: unknown): ParsedFrameMessage {
  const parsed = frameMessageSchema.safeParse(raw);

  if (!parsed.success) {
    return isBridgeEvent(raw)
      ? { status: 'refused', reason: 'nixie.send needs a name of 1 to 64 characters and JSON data' }
      : { status: 'ignored' };
  }

  const message = parsed.data;

  if (message.type === 'status') {
    return {
      status: 'message',
      message: { type: 'status', inputKey: message.inputKey, handlers: message.handlers },
    };
  }

  if (message.type === 'event') {
    if (message.data !== undefined && !isJSONWithin(message.data, pageEventDataLimitBytes)) {
      return { status: 'refused', reason: 'nixie.send data is over 2 KiB' };
    }

    return {
      status: 'message',
      message: { type: 'event', name: message.name, data: message.data, wake: message.wake },
    };
  }

  if (message.type === 'error') {
    return { status: 'message', message: { type: 'error', message: message.message } };
  }

  if (message.type === 'data') {
    return { status: 'message', message: { type: 'data', id: message.id, url: message.url } };
  }

  return { status: 'message', message: { type: message.type } };
}

function isBridgeEvent(raw: unknown): boolean {
  return z.object({ nixie: z.literal(true), type: z.literal('event') }).safeParse(raw).success;
}
