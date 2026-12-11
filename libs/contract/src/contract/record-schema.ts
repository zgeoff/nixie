import { z } from 'zod';
import { spanSchema } from '../span/span-schema';
import { audioLimits } from './audio-limits';
import { clippedPayloadSchema } from './clipped-payload-schema';
import { definitionNoticeSchema } from './definition-notice-schema';
import { imageLimits } from './image-limits';
import { invalidationFieldName } from './invalidation-field-name';
import { sequenceSchema } from './sequence-schema';
import { taskSchema } from './task-schema';
import { threadSchema } from './thread-schema';
import { toolCallSchema } from './tool-call-schema';

const imageSchema = z.object({ mediaType: z.enum(imageLimits.mediaTypes) });

const audioSchema = z.object({
  mediaType: z.enum(audioLimits.mediaTypes),
  bytes: z.int().nonnegative(),
  durationSeconds: z.int().nonnegative(),
  name: z.string().optional(),
});

export const versionRefSchema = z.object({
  itemID: z.string().min(1).max(200),
  version: z.int().nonnegative(),
});

const recallItemSchema = versionRefSchema.extend({ score: z.number().optional() });
const recallSchema = z.object({ items: z.array(recallItemSchema) });
const replyVoidReasonSchema = z.enum(['attempt_failed', 'attempt_lost', 'turn_dropped', 'silent']);
const tokenCountSchema = z.int().nonnegative();
const contextSchema = z.object({ size: tokenCountSchema, window: z.int().positive() });

const compactionSchema = z.object({
  postTokens: tokenCountSchema.optional(),
  preTokens: tokenCountSchema,
  trigger: z.enum(['manual', 'auto']),
});

const summarySchema = z.object({
  contextSize: tokenCountSchema.optional(),
  summaryTokens: tokenCountSchema,
  text: z.string().optional(),
  trigger: z.enum(['threshold', 'overflow']),
});

// the session that a turn opened from the event log, because its earlier session could not be resumed
const rebuildSchema = z.object({
  reason: z.enum(['lost', 'forget', 'persona', 'images']).nullable(),
});

const compactionFailureSchema = z.object({ failures: z.int().positive() });
const invalidationSchema = z.object({ scope: z.enum(['task_end', 'transcript']) });

export const versionTextSchema = versionRefSchema.extend({
  status: z.enum(['readable', 'shredded', 'unreadable', 'missing']),
  text: z.string().optional(),
});

export const listedActionSchema = z.object({ actionID: z.string(), tool: z.string() });

const taskMessageSchema = z.object({
  from: threadSchema,
  fromName: z.string(),
  hop: z.int().nonnegative(),
  kind: z.string(),
  messageID: z.string(),
  replyTo: z.string().optional(),
  text: z.string().optional(),
  to: threadSchema,
  woke: z.boolean(),
});

const exchangeNoticeSchema = z.object({
  link: z.object({ label: z.string(), messageID: z.string(), taskID: threadSchema }),
  text: z.string(),
});

const reminderSchema = z.object({
  // null when the version that holds the name is no longer stored
  name: z.string().nullable(),
  note: z.string(),
  scheduledFor: z.iso.datetime({ offset: true }),
  lateBySeconds: z.number().nullable(),
});

export const recordSchema = z.object({
  clipped: z.array(clippedPayloadSchema).optional(),
  compaction: compactionSchema.optional(),

  exchangeNotice: exchangeNoticeSchema.optional(),

  reminder: reminderSchema.optional(),

  compactionFailure: compactionFailureSchema.optional(),

  forget: z.object({ sequence: sequenceSchema }).optional(),

  // set on the start of an expiry that reached this thread, with the records of the thread whose
  // payload it removes
  expiry: z.object({ sequences: z.array(sequenceSchema) }).optional(),

  context: contextSchema.optional(),

  definitionNotice: definitionNoticeSchema.optional(),

  // set on an assistant's ask for a take-over, with the reason while it is readable
  handover: z.object({ reason: z.string().optional() }).optional(),

  // set on an invalidation of a thread's loop transcript: task_end when nixie removes an ended
  // task's keys, and transcript when a forget's finish invalidates every live transcript. A session
  // cleanup and a conversation reset write an invalidation with none.
  [invalidationFieldName]: invalidationSchema.optional(),

  // set on a record whose payload left because it grew old, which is no forget
  isExpired: z.literal(true).optional(),

  isRemoved: z.literal(true).optional(),

  isSilentTurn: z.literal(true).optional(),

  kind: z.string(),

  message: z
    .object({
      clientMessageId: z.uuid().optional(),

      images: z.array(imageSchema).optional(),

      audio: z.array(audioSchema).optional(),

      // set on a model reply that stands whatever becomes of its step, which no void names
      isKept: z.literal(true).optional(),

      // set on a model reply that a void record names, with the reason it names
      isVoided: z.literal(true).optional(),
      spans: z.array(spanSchema).optional(),
      text: z.string(),
      voidReason: replyVoidReasonSchema.optional(),
    })
    .optional(),

  moment: z
    .object({ momentID: z.string(), shortID: z.string(), title: z.string().optional() })
    .optional(),

  // set on the notice of a place.narrow call, with the place's key, or its ID once a forget took
  // the key, and the level it was lowered to; absent for a removal
  placeNarrowed: z
    .object({ place: z.string(), trust: z.string().optional(), isRemoved: z.boolean() })
    .optional(),

  proposal: z.object({ proposalID: z.string(), shortID: z.string() }).optional(),

  recall: recallSchema.optional(),
  recordedAt: z.date(),

  // set on the outcome of an action that removed a record for good, which names the record and the
  // call that asked for it
  removal: z
    .object({ kind: z.string(), sequence: sequenceSchema, callSequence: sequenceSchema.optional() })
    .optional(),

  sequence: sequenceSchema,

  // set on a skill that an allow rule applied at once, with the version it put in force
  skillNotice: z
    .object({ name: z.string(), skillHash: z.string(), isNew: z.boolean(), ruleID: z.string() })
    .optional(),

  stop: z.object({ cancelledActions: z.array(listedActionSchema) }).optional(),

  rebuild: rebuildSchema.optional(),

  summary: summarySchema.optional(),
  thread: threadSchema,

  task: taskSchema.optional(),

  taskMessage: taskMessageSchema.optional(),

  toolCall: toolCallSchema.optional(),

  // set on a void record, which names the reply it voids and the reason
  voidedReply: z.object({ sequence: sequenceSchema, reason: replyVoidReasonSchema }).optional(),
});
