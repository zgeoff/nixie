import { z } from 'zod';
import { guestReply } from './guest-reply.ts';

const id = z.number().int();

const foundControl = z.strictObject({
  control: z.string(),
  origin: z.string(),
  depth: z.number().int(),
});

// What the guest asks of nixie while it works.
const questionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('check-download'), ask: id, origin: z.string() }),

  // Before any request leaves while a tab holds a secret that nixie typed. The answer is why it must
  // not go, or null.
  z.strictObject({ kind: z.literal('check-request'), url: z.string(), text: z.string() }),

  // Once in type-secrets, when every control is found and each expected text matches.
  z.strictObject({
    kind: z.literal('open-fill'),

    // the ID of the ask that it belongs to
    ask: id,
    origin: z.string(),
    submitPostsTo: z.string().nullable().exactOptional(),
    controls: z.array(foundControl),
  }),
]);

export type GuestQuestion = z.infer<typeof questionSchema>;

export const fromGuestMessage = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('ready'),

    // Another ID means that every tab of the guest before it is closed.
    guest: z.string(),

    // Whether nothing was ever on this disk. Only the first hello of a guest hears true.
    isNewDisk: z.boolean(),
    checksDownloads: z.boolean().exactOptional(),
    readsReceipts: z.boolean().exactOptional(),
    interruptsOpen: z.boolean().exactOptional(),
  }),
  z.strictObject({ kind: z.literal('reply'), id, reply: guestReply }),
  z.strictObject({ kind: z.literal('question'), id, question: questionSchema }),

  // After a fill: the tab left the page or closed, and no card field holds a typed value. It goes to
  // every connection, because the one that asked for the fill may have closed.
  z.strictObject({
    kind: z.literal('fill-news'),
    tab: z.string(),
    page: z.number().int(),
    news: z.enum(['left', 'card-gone']),
  }),
  z.strictObject({ kind: z.literal('watch-ended') }),
]);

export type FromGuest = z.infer<typeof fromGuestMessage>;
