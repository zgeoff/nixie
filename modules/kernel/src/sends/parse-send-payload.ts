import { parseStored } from '@heynixie/events';
import { z } from 'zod';

const payloads = {
  // Each operation holds its intent to a schema of its own.
  'kernel.send-queued': z.object({ intent: z.json() }),
  'kernel.send-answered': z.object({ given: z.record(z.string(), z.json()) }),

  // A send that was done keeps what it sent, and a failed one its reason. Neither is there once the
  // action's own result holds it.
  'kernel.send-outcome': z.object({
    sent: z.json().exactOptional(),
    reason: z.string().exactOptional(),
  }),
};

export type SendPayloads = {
  readonly [Kind in keyof typeof payloads]: z.output<(typeof payloads)[Kind]>;
};

const readers: { readonly [Kind in keyof SendPayloads]: z.ZodType<SendPayloads[Kind]> } = payloads;

// The one reader of the sealed payload of each send event that keeps one.
export function parseSendPayload<Kind extends keyof SendPayloads>(
  kind: Kind,
  payload: unknown,
): SendPayloads[Kind] {
  return parseStored(kind, readers[kind], payload);
}
