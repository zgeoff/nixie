import { z } from 'zod';
import { field } from '../authoring/field.ts';
import type {
  ActionID,
  ActionRecord,
  ActionResult,
  ActivityPage,
  ActivityRequest,
  Answer,
  AnswerResult,
  ForgetResult,
  Question,
  QuestionID,
  QuestionsFilter,
  SendID,
  Status,
} from '../types.ts';
import type { ForgetRequest } from './types.ts';

// Every schema here also becomes a listing's JSON Schema, so each one stays representable: an ID is
// a refined string, never a custom type or a transform.
const actionID = z.string().min(1).refine(isActionID);
const questionID = z.string().min(1).refine(isQuestionID);
const sendID = z.string().min(1).refine(isSendID);
const subjectRef = z.object({ type: z.string(), id: z.string() });
const pathPart = z.union([z.string(), z.number()]);
const path = z.array(pathPart);
const credit = z.object({ item: subjectRef, version: z.number() });
const detail = z.json().exactOptional();
const rulingReason = z.object({ text: z.string(), credits: z.array(credit), detail });
const presence = z.object({ transport: z.string(), evidence: z.json() });
const code = z.string().exactOptional();
const issue = z.object({ path, message: z.string(), code });
const issues = z.array(issue);
const subjectRefs = z.array(subjectRef);
const sources = subjectRefs.exactOptional();
const atMs = z.number();
const isPrivate = z.literal(true).exactOptional();

const withdrawnBy = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stop'), cause: subjectRef }),
  z.object({ kind: z.literal('forget'), subject: subjectRef }),
  z.object({ kind: z.literal('asker') }),
  z.object({ kind: z.literal('changed'), subject: subjectRef }),
]);

const expirySource = z.enum(['operation', 'policy']);
const abandonedBy = z.enum(['owner', 'forget', 'ruling', 'stop']);

const outcome = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), sent: z.unknown(), confirmedBy: z.string().nullable() }),
  z.object({ kind: z.literal('failed'), reason: z.string() }),
  z.object({ kind: z.literal('unknown'), attempts: z.number() }),
  z.object({ kind: z.literal('abandoned'), by: abandonedBy }),
]);

const optionalReason = rulingReason.exactOptional();

const actionResult = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), actionID, value: z.unknown(), sources, isPrivate }),
  z.object({
    kind: z.literal('refused'),
    actionID,
    refusal: z.unknown(),
    sentence: z.string().exactOptional(),
  }),
  z.object({ kind: z.literal('denied'), actionID, reason: rulingReason }),
  z.object({
    kind: z.literal('rejected'),
    actionID,
    byActorID: z.string(),
    note: z.string().exactOptional(),
  }),
  z.object({
    kind: z.literal('asked'),
    actionID,
    questionID,
    shortID: z.string(),
    reason: optionalReason,
  }),
  z.object({ kind: z.literal('withdrawn'), actionID, by: withdrawnBy }),
  z.object({ kind: z.literal('expired'), actionID, source: expirySource }),
  z.object({
    kind: z.literal('sending'),
    actionID,
    sendID,
    sources,
    isPrivate,
  }),
  z.object({
    kind: z.literal('sent'),
    actionID,
    outcome,
    sources,
    isPrivate,
  }),
  z.object({ kind: z.literal('invalid'), issues }),
  z.object({ kind: z.literal('unreachable'), operation: z.string() }),
  z.object({ kind: z.literal('revoked'), cause: subjectRef }),
  z.object({ kind: z.literal('failed'), actionID, reason: z.string() }),
  z.object({ kind: z.literal('stopped'), hasBegun: z.boolean() }),
  z.object({ kind: z.literal('diverged'), operation: z.string(), once: z.string() }),
]) satisfies z.ZodType<ActionResult>;

const editKind = z.enum(['text', 'time', 'list']);
const editSchema = z.record(z.string(), z.unknown());
const clears = z.array(path).exactOptional();

const fieldEdit = z.union([
  z.object({ path, clears, kind: editKind }),
  z.object({ path, clears, kind: z.literal('schema'), schema: editSchema }),
]);

const label = z.string();
const point = z.object({ x: z.number(), y: z.number() }).exactOptional();

const cardLine = z.union([
  z.object({ label, value: z.string(), edit: fieldEdit.exactOptional() }),
  z.object({ label, html: z.string() }),
  z.object({ label, file: subjectRef, point }),
]);

const description = z.object({
  sentence: z.string(),
  fields: z.array(cardLine),
  approveLabel: z.string().exactOptional(),
  approvingChangesNothing: z.literal(true).exactOptional(),
});

const closedState = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('answered'),
    byActorID: z.string(),
    choice: z.string(),
    atMs,
    presence: presence.nullable(),
  }),
  z.object({ kind: z.literal('withdrawn'), by: withdrawnBy, atMs }),
  z.object({ kind: z.literal('expired'), source: expirySource, atMs }),
]);

const openState = z.object({ kind: z.literal('open') });
const questionState = z.discriminatedUnion('kind', [openState, ...closedState.options]);

const questionReason = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ruling'), reason: rulingReason, sendID: sendID.nullable() }),
  z.object({ kind: z.literal('unknown-send'), sendID, attempts: z.number() }),
]);

const choice = z.object({
  choice: z.string(),
  label: z.string(),
  takesEdits: z.boolean().exactOptional(),
});

const questionDescription = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('drawn'), value: description, version: z.string() }),
  z.object({ kind: z.literal('failed') }),
]);

const expiry = z.object({ atMs, source: expirySource }).nullable();

const question = z.object({
  id: questionID,
  shortID: z.string(),
  actionID,
  operation: z.string(),
  actorID: z.string(),
  cause: subjectRefs,
  reason: questionReason,
  choices: z.array(choice),
  description: questionDescription,
  raisedAtMs: z.number(),
  expiry,
  laterUntilMs: z.number().nullable(),
  state: questionState,
}) satisfies z.ZodType<Question>;

const ruling = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('allow'), reason: rulingReason }),
  z.object({ kind: z.literal('deny'), reason: rulingReason }),
  z.object({
    kind: z.literal('ask'),
    reason: rulingReason,
    expiresAtMs: z.number().exactOptional(),
  }),
]);

const recordRuling = z.object({
  check: z.enum(['new', 'answer', 'attempt']),
  phase: z.enum(['before-prepare', 'commit']),
  ruling,
  atMs,
});

const resultKind = z.enum([
  'done',
  'refused',
  'denied',
  'rejected',
  'asked',
  'withdrawn',
  'expired',
  'sending',
  'sent',
  'invalid',
  'unreachable',
  'revoked',
  'failed',
  'stopped',
  'diverged',
]);

const recordSend = z.object({
  sendID,
  outcome: z.enum(['done', 'failed', 'unknown', 'abandoned', 'pending']),
  sources: subjectRefs,
});

const accountField = z.object({ label: z.string(), value: z.string() });
const account = z.object({ sentence: z.string(), fields: z.array(accountField) });

const actionRecord = z.object({
  id: actionID,
  shortID: z.string(),
  operation: z.string(),
  account: account.nullable(),
  actorID: z.string(),
  cause: subjectRefs,
  atMs,
  rulings: z.array(recordRuling),
  reads: subjectRefs,
  sources: z.union([subjectRefs, z.literal('untraced')]),
  result: resultKind,
  sends: z.array(recordSend),
}) satisfies z.ZodType<ActionRecord>;

const edit = z.object({ path, value: z.json() });
const cursor = z.int().min(0).exactOptional();
const limit = z.int().min(1).max(200).exactOptional();

export const ACTIVITY_LIMIT = { default: 50, most: 200 } as const;
const hold = z.object({ subject: subjectRef, reason: z.string(), sinceMs: atMs });

const failingWorker = z.object({
  worker: z.string(),
  times: z.int(),
  sinceMs: atMs,
  reason: z.string(),
});

export const KERNEL_OP_SCHEMAS = {
  nothing: z.null(),
  onlyRequest: z.strictObject({ only: subjectRef.exactOptional() }),
  unknownSubject: z.object({ code: z.literal('unknown-subject'), subject: subjectRef }),
  answer: z.strictObject({
    questionID,
    choice: z.string(),
    seenDescriptionVersion: z.string().nullable(),
    edits: z.array(edit).exactOptional(),
    note: z.string().min(1).max(500).exactOptional(),
    laterUntilMs: z.int().exactOptional(),
  }) satisfies z.ZodType<Answer>,
  withdrawRequest: z.strictObject({ questionID }),
  withdrawn: z.object({ state: z.enum(['withdrawn', 'closed']) }),
  notYours: z.object({ code: z.literal('not-yours') }),
  answerResult: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('answered'), result: actionResult }),
    z.object({ kind: z.literal('not-run'), result: actionResult }),
    z.object({ kind: z.literal('kept'), by: z.array(hold) }),
    z.object({ kind: z.literal('later'), untilMs: z.number() }),
    z.object({ kind: z.literal('stale'), current: description }),
    z.object({ kind: z.literal('closed'), state: closedState, result: actionResult.nullable() }),
    z.object({ kind: z.literal('invalid-edit'), issues }),
    z.object({ kind: z.literal('unknown'), questionID }),
  ]) satisfies z.ZodType<AnswerResult>,
  questionsFilter: z.strictObject({
    cause: subjectRef.exactOptional(),
    state: z.enum(['open', 'answered', 'withdrawn', 'expired']).exactOptional(),
  }) satisfies z.ZodType<QuestionsFilter>,
  questions: z.array(question),
  actorsRequest: z.strictObject({}) satisfies z.ZodType<Readonly<Record<string, never>>>,
  actors: z.array(z.object({ id: z.string(), role: z.string(), label: z.string() })),
  status: z.object({
    holds: z.array(hold),
    failing: z.array(failingWorker),
  }) satisfies z.ZodType<Status>,
  activityRequest: z
    .strictObject({
      afterSeq: cursor,
      newestFirst: z.literal(true).exactOptional(),
      beforeSeq: cursor,
      limit,
      fromMs: field.time().exactOptional(),
      toMs: field.time().exactOptional(),
      about: subjectRef.exactOptional(),
    })
    .refine((request) => request.newestFirst === true || request.beforeSeq === undefined, {
      message: 'beforeSeq pages newest first, so it needs newestFirst: true',
    })
    .refine((request) => request.newestFirst !== true || request.afterSeq === undefined, {
      message: 'afterSeq pages oldest first, so leave out newestFirst',
    }) satisfies z.ZodType<ActivityRequest>,
  activityPage: z.object({
    records: z.array(actionRecord),
    nextAfterSeq: z.int().min(0),
    nextBeforeSeq: z.int().min(0).nullable(),
    hasMore: z.boolean(),
  }) satisfies z.ZodType<ActivityPage>,
  resultRequest: z.strictObject({ actionID }),
  resultRead: z.object({ result: actionResult.nullable() }),
  resultRefusal: z.object({ code: z.literal('unknown-action') }),
  forgetRequest: z.strictObject({ subject: subjectRef }) satisfies z.ZodType<ForgetRequest>,
  forgetResult: z.object({
    erasedEvents: z.int(),
    erasedResults: z.int(),
    withdrawnQuestions: z.int(),
    abandonedSends: z.int(),
  }) satisfies z.ZodType<ForgetResult>,
};

function isActionID(value: string): value is ActionID {
  return value !== '';
}

function isQuestionID(value: string): value is QuestionID {
  return value !== '';
}

function isSendID(value: string): value is SendID {
  return value !== '';
}
