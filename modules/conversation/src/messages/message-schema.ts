import { field } from '@heynixie/kernel';
import { z } from 'zod';

const messageFileSchema = z.object({
  file: z.string(),
  name: z.string(),
  bytes: z.number(),
  mediaType: z.string(),
});

const fileIDsSchema = z.array(field.file()).optional();
const actorAuthorSchema = z.object({ kind: z.literal('actor'), actorID: z.string() });
const senderAuthorSchema = z.object({ kind: z.literal('sender'), sender: z.string() });
const authorSchema = z.discriminatedUnion('kind', [actorAuthorSchema, senderAuthorSchema]);
const head = { messageID: z.string(), atMs: field.time() };

// An actor's text is the words that actor wrote. A sender's text comes from another feature, so it
// carries no field mark that would present it as the owner's words.
// A message whose sealed text would not open is reported as damaged, never dropped.
export const messageSchema = z.union([
  z.object({
    ...head,
    author: actorAuthorSchema,
    state: z.literal('present'),
    text: field.ownerText(),
    file: messageFileSchema.optional(),
    files: fileIDsSchema,
  }),
  z.object({
    ...head,
    author: senderAuthorSchema,
    state: z.literal('present'),
    text: z.string(),
    file: messageFileSchema.optional(),
    files: fileIDsSchema,
  }),
  z.object({ ...head, author: authorSchema, state: z.literal('forgotten') }),
  z.object({ ...head, author: authorSchema, state: z.literal('damaged'), detail: z.string() }),
]);

export type ConversationMessage = z.infer<typeof messageSchema>;

export type MessageAuthor = z.infer<typeof authorSchema>;
