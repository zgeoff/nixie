import { z } from 'zod';

// The shapes conversation's operations answer, read at the port, so a change there fails loudly here.
const authorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('actor'), actorID: z.string() }),
  z.object({ kind: z.literal('sender'), sender: z.string() }),
]);

const headSchema = z.object({ messageID: z.string(), atMs: z.int(), author: authorSchema });
const sourceSchema = z.object({ sender: z.string(), type: z.string(), id: z.string() });

const fileSchema = z.object({
  file: z.string(),
  name: z.string(),
  bytes: z.int(),
  mediaType: z.string(),
});

const presentSchema = headSchema.extend({
  state: z.literal('present'),
  text: z.string(),
  file: fileSchema.optional(),
});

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
    z.object({
      kind: z.literal('forgotten'),
      sources: z.array(sourceSchema),
    }),
    z.object({ kind: z.literal('already-forgotten') }),
    z.object({ kind: z.literal('not-found') }),
  ]),
  interrupted: z.object({ kind: z.enum(['interrupted', 'idle']) }),
  readFile: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('file'),
      name: z.string(),
      mediaType: z.string(),
      content: z.base64(),
    }),
    z.object({ kind: z.literal('not-found') }),
    z.object({ kind: z.literal('damaged'), message: z.string() }),
  ]),
  forgotRun: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('forgotten') }),
    z.object({ kind: z.literal('not-found') }),
  ]),
};

export type PortMessage = z.output<typeof messageSchema>;
