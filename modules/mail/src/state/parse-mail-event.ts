import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { MAILBOX_KINDS, MAIL_KINDS } from '../constants.ts';

const connectedClear = z.object({
  secretRef: z.string().min(1),
  actionID: z.string().min(1),
  startsAtMs: z.int(),
});

const connectedPayload = z.object({ address: z.string().min(1) });
const originClear = z.object({ origin: z.string().min(1) });
const cursorClear = z.object({ cursor: z.json() });

const writtenClear = {
  threadID: z.string().min(1),
  mailboxID: z.string().min(1),
  messageDigest: z.string().nullable(),
  atMs: z.int(),
};

const receivedClear = z.object({ ...writtenClear, hostID: z.string().min(1) });
const queuedClear = z.object(writtenClear);
const sentClear = z.object({ hostID: z.string().min(1).nullable() });
const failedClear = z.object({ mayHaveGone: z.boolean() });

const attachment = z.object({
  name: z.string(),
  mediaType: z.string(),
  bytes: z.int().min(0),

  // null for one that nixie didn't keep
  fileID: z.string().min(1).nullable(),
});

const words = {
  from: z.string(),
  to: z.array(z.string()),
  subject: z.string(),
  text: z.string(),
  attachments: z.array(attachment),
  messageID: z.string().nullable(),
  references: z.array(z.string()),
};

const receivedPayload = z.object({
  ...words,
  toTotal: z.int().min(0),
  cc: z.array(z.string()),
  ccTotal: z.int().min(0),
  html: z.string(),
  isCut: z.boolean(),
  attachmentsTotal: z.int().min(0),
});

const queuedPayload = z.object(words);

export type ReceivedPayload = z.output<typeof receivedPayload>;

export type QueuedPayload = z.output<typeof queuedPayload>;

// Each throws UnreadableEventError for a shape that nixie never writes.
export const parseMailEvent = {
  connectedClear: (clear: JsonObject) =>
    parseStored(MAILBOX_KINDS.connected, connectedClear, clear),
  connectedPayload: (payload: JsonObject) =>
    parseStored(MAILBOX_KINDS.connected, connectedPayload, payload),
  originClear: (clear: JsonObject) => parseStored(MAILBOX_KINDS.originFound, originClear, clear),
  cursorClear: (clear: JsonObject) => parseStored(MAILBOX_KINDS.cursorMoved, cursorClear, clear),
  receivedClear: (clear: JsonObject) => parseStored(MAIL_KINDS.received, receivedClear, clear),
  receivedPayload: (payload: JsonObject) =>
    parseStored(MAIL_KINDS.received, receivedPayload, payload),
  queuedClear: (clear: JsonObject) => parseStored(MAIL_KINDS.queued, queuedClear, clear),
  queuedPayload: (payload: JsonObject) => parseStored(MAIL_KINDS.queued, queuedPayload, payload),
  sentClear: (clear: JsonObject) => parseStored(MAIL_KINDS.sent, sentClear, clear),
  failedClear: (clear: JsonObject) => parseStored(MAIL_KINDS.failed, failedClear, clear),
} as const;
