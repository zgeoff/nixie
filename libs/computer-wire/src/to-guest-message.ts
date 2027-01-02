import { z } from 'zod';
import { guestAsk } from './guest-ask.ts';

const id = z.number().int();
const typedValue = z.strictObject({ control: z.string(), value: z.string() });

const answerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('check-download'), allowed: z.boolean() }),
  z.strictObject({ kind: z.literal('check-request'), refusal: z.string().nullable() }),

  // null when nixie opens nothing, and the guest then types nothing
  z.strictObject({
    kind: z.literal('open-fill'),
    values: z.array(typedValue).nullable(),
  }),
]);

export type NixieAnswer = z.infer<typeof answerSchema>;

const helloSchema = z.strictObject({
  kind: z.literal('hello'),

  // A guest that another nixie started ends, and a new one takes its place.
  nixie: z.string(),
  previewGuest: z.string().exactOptional(),
  timeZone: z.string(),
  locale: z.string().nullable(),

  // The number of the first tab that a new guest opens, past every one that nixie knows.
  firstTab: z.number().int(),
});

export type Hello = z.infer<typeof helloSchema>;

// From nixie to the guest. Bytes of the screen go as a frame of their own.
export const toGuestMessage = z.discriminatedUnion('kind', [
  helloSchema,
  z.strictObject({ kind: z.literal('ask'), id, ask: guestAsk }),

  // Only a take-over waits for the guest to finish interrupting the open.
  z.strictObject({
    kind: z.literal('give-up'),
    id,
    reason: z.literal('take-over').exactOptional(),
  }),
  z.strictObject({ kind: z.literal('answer'), id, answer: answerSchema }),

  // The connection's own look at the screen, at most one.
  z.strictObject({ kind: z.literal('watch') }),
  z.strictObject({ kind: z.literal('unwatch') }),
]);

export type ToGuest = z.infer<typeof toGuestMessage>;
