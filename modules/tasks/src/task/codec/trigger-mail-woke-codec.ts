import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

const matchSchema = z.strictObject({
  from: z.array(z.string()).exactOptional(),
  subject: z.string().exactOptional(),
  thread: z.string().exactOptional(),
  body: z.string().exactOptional(),
});

const ruleSchema = z.object({
  ruleID: z.string(),
  shortID: z.string(),
  match: matchSchema,
  expiresAt: z.number().nullable(),
});

// `arrived` is the sequence of the mail's arrival record, and `mailbox` is the mailbox's key, so a
// forget of one mailbox finds the wakes that show its mail
const wokeMessageSchema = z.object({
  arrived: z.int(),
  mailbox: z.string(),
  messageID: z.string(),
  threadID: z.string(),
  receivedAt: z.number(),
});

const wokeSchema = z.object({
  taskID: z.string(),
  rules: z.array(ruleSchema),

  // oldest first
  mails: z.array(wokeMessageSchema),
});

// One wake of a target by the mail that its wake rules matched, on the target's thread. It carries
// what its render needs, so the render reads no other record. The sender and the subject of each
// mail sit in the record's erasable fields, so a forget destroys them.
export const triggerMailWokeCodec = defineRecordCodec('trigger.mail_woke', wokeSchema);

const erasableMessageSchema = z.object({
  arrived: z.int(),
  from: z.string(),
  subject: z.string(),

  // a text's body, which a mail's fields lack
  body: z.string().exactOptional(),
});

// The erasable part of a wake: one entry per mail, in the order of the payload's mails.
export const wokeFieldsSchema = z.object({ mails: z.array(erasableMessageSchema) });
