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
  z.object({ kind: z.literal('asker') }),
  z.object({ kind: z.literal('changed'), subject: subjectRef }),
]);

const outcomeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), sent: z.unknown(), confirmedBy: z.string().nullable() }),
  z.object({ kind: z.literal('failed'), reason: z.string() }),
  z.object({ kind: z.literal('unknown'), attempts: z.int() }),
  z.object({
    kind: z.literal('abandoned'),
    by: z.enum(['owner', 'forget', 'ruling', 'stop']),
  }),
]);

// Every way an action can end, as a value: a ruling, a question and a feature's refusal are never
// transport errors. diverged comes back as invalid, naming the client action ID.
export const wireActionResult = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), actionID, value: z.unknown() }),
  z.object({
    kind: z.literal('refused'),
    actionID,
    refusal: z.unknown(),
    sentence: z.string().optional(),
  }),
  z.object({ kind: z.literal('denied'), actionID, reason: rulingReasonSchema }),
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

export const challengeResult = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('issued'),
    challenge: z.string(),
    rpID: z.string(),
    timeoutMs: z.int(),
  }),
  z.object({ kind: z.literal('unavailable') }),
  z.object({ kind: z.literal('invalid'), issues: issuesSchema }),
]);
