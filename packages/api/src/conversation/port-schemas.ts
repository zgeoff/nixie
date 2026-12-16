import { z } from 'zod';

// The shapes conversation's operations answer, read at the port, so a change there fails loudly here.
const authorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('actor'), actorID: z.string() }),
  z.object({ kind: z.literal('sender'), sender: z.string() }),
]);

const headSchema = z.object({ messageID: z.string(), atMs: z.int(), author: authorSchema });
const presentSchema = headSchema.extend({ state: z.literal('present'), text: z.string() });
const forgottenSchema = headSchema.extend({ state: z.literal('forgotten') });
const damagedSchema = headSchema.extend({ state: z.literal('damaged') });

const messageSchema = z.discriminatedUnion('state', [
  presentSchema,
  forgottenSchema,
  damagedSchema,
]);

export const PORT_SCHEMAS = {
  messages: z.array(messageSchema),
  posted: z.object({
    messageID: z.string(),
    repeat: z.enum(['same-text', 'other-text']).optional(),
  }),
  forgotten: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('forgotten') }),
    z.object({ kind: z.literal('already-forgotten') }),
    z.object({ kind: z.literal('not-found') }),
  ]),
  interrupted: z.object({ kind: z.enum(['interrupted', 'idle']) }),
};

export type PortMessage = z.output<typeof messageSchema>;
