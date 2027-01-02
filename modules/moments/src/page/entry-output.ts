import { field } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { z } from 'zod';

const pasted = z.strictObject({
  start: z.int(),
  end: z.int(),
  source: z.enum(['pasted', 'dropped']),
});

const rest = {
  // The message of a thread that this one stands for, which holds the words.
  reference: field.subject().exactOptional(),
  pasted: z.array(pasted).exactOptional(),
  fileIDs: z.array(field.file()).exactOptional(),
  isCut: z.boolean(),
};

const fromThread = z.strictObject({ thread: field.id(THREAD_SUBJECT_TYPE) });
const fromFeature = z.strictObject({ feature: z.string() });

// Words of the user, or of the thread that reads them back.
const said = z.strictObject({
  messageID: field.id('threads.message'),
  who: z.enum(['user', 'assistant']),
  atMs: field.time(),

  // null once the message was forgotten.
  text: z.string().nullable(),
  ...rest,
});

// Words that neither the user nor the reader said, which read as text from outside.
const passedOn = z.strictObject({
  messageID: field.id('threads.message'),
  who: z.enum(['assistant', 'others']),
  sentBy: z.union([fromThread, fromFeature]),
  atMs: field.time(),
  text: field.outsideText().nullable(),
  ...rest,
});

const toolUse = z.strictObject({
  // null for a tool use that began no action.
  actionID: field.id('kernel.action').nullable(),
  name: z.string(),

  // null while it ran.
  outcome: z.string().nullable(),
  atMs: field.time(),

  // The input as JSON text, and what the tool returned. null when it still
  // ran, had expired or is forgotten.
  input: field.outsideText().nullable(),
  result: field.outsideText().nullable(),
  isCut: z.boolean(),
});

export const entryOutput = z.union([said, passedOn, toolUse]);

export type MomentEntry = z.input<typeof entryOutput>;

export type MessageEntry = Exclude<MomentEntry, { readonly name: string }>;

export type ToolUseEntry = Extract<MomentEntry, { readonly name: string }>;
