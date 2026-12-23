import { z } from 'zod';
import { subjectRef } from './subject-ref.ts';

const actionID = z.string();
const pathStep = z.union([z.string(), z.number()]);
const issueSchema = z.object({ path: z.array(pathStep).readonly(), message: z.string() });
const issuesSchema = z.array(issueSchema).readonly();
const creditSchema = z.object({ item: subjectRef, version: z.int() });

const rulingReasonSchema = z.object({
  text: z.string(),
  credits: z.array(creditSchema).readonly(),
  detail: z.unknown().optional(),
});

const withdrawnBySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stop'), cause: subjectRef }),
  z.object({ kind: z.literal('forget'), subject: subjectRef }),
  z.object({ kind: z.literal('changed'), subject: subjectRef }),
  z.object({ kind: z.literal('asker') }),
]);

const holdSchema = z.object({ subject: subjectRef, reason: z.string(), sinceMs: z.int() });

const outcomeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), sent: z.unknown(), confirmedBy: z.string().nullable() }),
  z.object({
    kind: z.literal('failed'),
    reason: z.string(),
    tooLate: z.literal(true).optional(),
    mayHaveGone: z.literal(true).optional(),
  }),
  z.object({ kind: z.literal('unknown'), attempts: z.int() }),
  z.object({
    kind: z.literal('abandoned'),
    by: z.enum(['owner', 'forget', 'ruling', 'stop']),
    mayHaveGone: z.literal(true).optional(),
  }),
]);

// Every way an action can end, as a value: a ruling, a question and a feature's refusal are never
// transport errors. Other input under a used client action ID is one: CLIENT_ACTION_ID_REUSED.
export const wireActionResult = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), actionID, value: z.unknown() }),
  z.object({
    kind: z.literal('refused'),
    actionID,
    refusal: z.unknown(),
    sentence: z.string().optional(),
  }),
  z.object({
    kind: z.literal('denied'),
    actionID,
    reason: rulingReasonSchema,
    canRetry: z.literal(true).optional(),
  }),
  z.object({
    kind: z.literal('rejected'),
    actionID,
    byActorID: z.string(),
    note: z.string().optional(),
  }),
  z.object({
    kind: z.literal('asked'),
    actionID,
    questionID: z.string(),
    shortID: z.string(),
  }),
  z.object({
    kind: z.literal('withdrawn'),
    actionID,
    by: withdrawnBySchema,
  }),
  z.object({ kind: z.literal('expired'), actionID, source: z.enum(['operation', 'policy']) }),
  z.object({
    kind: z.literal('sending'),
    actionID,
    sendID: z.string(),
    heldBy: z.array(holdSchema).readonly().optional(),
  }),
  z.object({
    kind: z.literal('sent'),
    actionID,
    outcome: outcomeSchema,
  }),
  z.object({ kind: z.literal('invalid'), issues: issuesSchema }),
  z.object({ kind: z.literal('unreachable'), operation: z.string() }),
  z.object({ kind: z.literal('revoked'), cause: subjectRef }),
  z.object({ kind: z.literal('failed'), actionID, reason: z.string() }),
  z.object({ kind: z.literal('stopped'), hasBegun: z.boolean() }),
]);

export const digestResult = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('parsed'), inputDigest: z.string() }),
  z.object({ kind: z.literal('invalid'), issues: issuesSchema }),
]);
