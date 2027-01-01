import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { pastedSpansSchema } from '../chat/schema/pasted-spans-schema.ts';
import { FILES_ISSUE, postInput } from '../chat/schema/post-input.ts';

const userAuthor = z.object({ kind: z.literal('user') });
const agentAuthor = z.object({ kind: z.literal('agent'), agentID: z.string() });

// Nothing writes a reminder author or its message types any more. They stay so that posts already in
// a thread still open.
const reminderAuthor = z.object({ kind: z.literal('reminder'), reminderID: z.string() });
const featureAuthor = z.object({ kind: z.literal('feature'), feature: z.string() });

const authorSchema = z.discriminatedUnion('kind', [
  userAuthor,
  agentAuthor,
  reminderAuthor,
  featureAuthor,
]);

const messageWords = z.object({
  text: z.string(),
  pasted: pastedSpansSchema.exactOptional(),
  fileIDs: z.array(field.file()).exactOptional(),
  zone: z.string().exactOptional(),
  writtenAtMs: z.number().exactOptional(),
  session: z.string().exactOptional(),
});

const replyAuthor = z.object({ name: z.string().nullable(), model: z.string() });
const replyAuthorField = replyAuthor.nullable().exactOptional();

// What a message is about, which its reader can open, such as the record that a feature reports on.
const aboutSchema = z.object({ type: z.string(), id: z.string() });

const messageMetadata = z.object({
  author: authorSchema,
  about: aboutSchema.exactOptional(),
  originThreadID: z.string().nullable(),
  scheduleID: z.string().nullable(),
  replyTo: z.string().nullable(),
  recipientMembershipIDs: z.array(z.string()),
  turnID: z.string().nullable(),
  sourceMessageID: z.string().nullable(),
  sourceInboxID: z.string().nullable(),
  sourceActionID: z.string().nullable(),
});

const historySource = z.object({
  eventID: z.string(),
  field: z.enum(['brief', 'text']),
});

const storedMetadata = messageMetadata.extend({ historySource: historySource.optional() });

const receiptSchema = z.object({
  threadID: z.string(),
  messageID: z.string(),
  wakes: z.boolean(),
  wakeLimitReached: z.boolean(),
});

const writeRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unknown-agent') }),
  z.object({ kind: z.literal('unknown-author') }),
  z.object({ kind: z.literal('unknown-thread') }),
  z.object({ kind: z.literal('unknown-reply') }),
  z.object({ kind: z.literal('membership-changed'), membershipVersion: z.number() }),
  z.object({ kind: z.literal('no-file'), fileID: z.string() }),
  z.object({ kind: z.literal('too-many-files'), fileID: z.string() }),
]);

const messageInput = z.object({
  message: postInput.shape.text.describe('The words to post. Leave them blank only with a file.'),
  files: z
    .array(field.file())
    .refine((files) => new Set(files).size === files.length, { error: FILES_ISSUE })
    .optional()
    .describe('IDs of files to attach.'),
});

const threadIDInput = field.id('conversation.thread').describe('The ID of the thread.');
const cursorInput = z.string().optional().describe('The next cursor from the previous page.');

const participantSchema = z.object({
  membershipID: z.string(),
  threadID: z.string(),
  inboxID: z.string(),
  agentID: z.string(),
  model: z.string().nullable(),
});

const threadSchema = z.object({
  threadID: z.string(),
  membershipVersion: z.number(),
  participants: z.array(participantSchema),
});

const summarySchema = threadSchema.extend({
  subject: z.string(),

  // How long each agent sits idle before its heartbeat, or null for none.
  heartbeatMinutes: z.int().positive().nullable(),
  hasCustomTitle: z.literal(true).exactOptional(),
});

const threadTitle = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\r\n\u2028\u2029]+$/u);

const historyMessage = messageMetadata.omit({ sourceInboxID: true, sourceActionID: true }).extend({
  messageID: z.string(),
  atMs: z.number(),
  state: z.literal('fresh-start').exactOptional(),
  text: z.string().nullable(),
  pasted: messageWords.shape.pasted,
  fileIDs: messageWords.shape.fileIDs,
  zone: messageWords.shape.zone,
  writtenAtMs: messageWords.shape.writtenAtMs,
  session: messageWords.shape.session,
  replyAuthor: replyAuthorField,
});

const messageID = z.union([field.id('conversation.message'), field.id('threads.message')]);

// An agent reads each message by the short ID that its other tools take.
const modelMessage = historyMessage.extend({
  messageID: field.id('conversation.message'),
  replyTo: messageID.nullable(),
  sourceMessageID: field.id('threads.message').nullable(),
});

const modelHistoryMessage = z.union([
  modelMessage.extend({ author: userAuthor }),
  modelMessage.extend({
    author: agentAuthor,
    turnID: z.null(),
    text: field.modelText().nullable(),
  }),
  modelMessage.extend({
    author: agentAuthor,
    turnID: z.string(),
    text: field.outsideText().nullable(),
  }),
  modelMessage.extend({ author: reminderAuthor, text: field.modelText().nullable() }),
  modelMessage.extend({ author: featureAuthor, text: field.outsideText().nullable() }),
]);

const modelHistoryPage = z
  .object({
    items: z.array(modelHistoryMessage),
    next: z.string().nullable(),
  })
  .meta({ showsModelText: true });

export const schemas = {
  authorSchema,
  messageWords,
  replyAuthor,
  messageMetadata,
  historySource,
  storedMetadata,
  receiptSchema,
  writeRefusal,
  messageInput,
  threadIDInput,
  cursorInput,
  participantSchema,
  threadSchema,
  summarySchema,
  threadTitle,
  historyMessage: historyMessage.extend({ visibility: z.literal('transcript').exactOptional() }),
  modelHistoryPage,
};
