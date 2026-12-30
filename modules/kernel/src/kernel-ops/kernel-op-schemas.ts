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
  ForgetRefusal,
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
const namedSubject = subjectRef.meta({ field: 'subject', subjectTypes: [] });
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
const atMs = field.time();

const withdrawnBy = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stop'), cause: subjectRef }),
  z.object({ kind: z.literal('forget'), subject: subjectRef }),
  z.object({ kind: z.literal('asker') }),
  z.object({ kind: z.literal('changed'), subject: subjectRef }),
]);

const expirySource = z.enum(['operation', 'policy']);
const abandonedBy = z.enum(['owner', 'forget', 'ruling', 'stop']);
const mayHaveGone = z.literal(true).exactOptional();
const tooLate = z.literal(true).exactOptional();

const outcome = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), sent: z.unknown(), confirmedBy: z.string().nullable() }),
  z.object({ kind: z.literal('failed'), reason: z.string(), tooLate, mayHaveGone }),
  z.object({ kind: z.literal('unknown'), attempts: z.number() }),
  z.object({ kind: z.literal('abandoned'), by: abandonedBy, mayHaveGone }),
]);

const hold = z.object({ subject: subjectRef, reason: z.string(), sinceMs: field.time() });
const optionalReason = rulingReason.exactOptional();
const userEdit = z.object({ path, label: z.string(), value: z.json() });
const edits = z.array(userEdit).exactOptional();

const actionResult = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), actionID, value: z.unknown(), sources, edits }),
  z.object({
    kind: z.literal('refused'),
    actionID,
    refusal: z.unknown(),
    sentence: z.string().exactOptional(),
    edits,
  }),
  z.object({
    kind: z.literal('denied'),
    actionID,
    reason: rulingReason,
    canRetry: z.literal(true).exactOptional(),
    edits,
  }),
  z.object({
    kind: z.literal('rejected'),
    actionID,
    byActorID: z.string(),
    note: z.string().exactOptional(),
    earlierShortID: z.string().exactOptional(),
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
    heldBy: z.array(hold).exactOptional(),
    edits,
  }),
  z.object({
    kind: z.literal('sent'),
    actionID,
    outcome,
    sources,
    edits,
  }),
  z.object({ kind: z.literal('invalid'), issues }),
  z.object({ kind: z.literal('unreachable'), operation: z.string() }),
  z.object({ kind: z.literal('revoked'), cause: subjectRef, edits }),
  z.object({ kind: z.literal('failed'), actionID, reason: z.string(), edits }),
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
const point = z.object({ x: z.number(), y: z.number() });
const fileFacts = z.object({ name: z.string(), type: z.string() });

const descriptionField = z.union([
  z.object({ label, value: z.string(), edit: fieldEdit.exactOptional() }),
  z.object({ label, edit: fieldEdit }),
  z.object({ label, html: z.string() }),
  z.object({
    label,
    file: subjectRef,
    point: point.exactOptional(),
    facts: fileFacts.exactOptional(),
  }),
]);

const description = z.object({
  sentence: z.string(),
  fields: z.array(descriptionField),
  approveLabel: z.string().exactOptional(),
});

const leftOut = z.object({ name: z.string(), reason: z.string() });

// An error can quote what came from outside, so the assistant reads the reason as text from there.
const failingWorker = z.object({
  worker: z.string(),
  times: z.int().min(1),
  sinceMs: field.time(),
  reason: field.outsideText(),
  send: z
    .object({
      actionID: actionID.meta({ field: 'id', subjectType: 'kernel.action' }),
      operation: z.string(),
    })
    .exactOptional(),
  untilRestart: z.literal(true).exactOptional(),
  needsRebuild: z.literal(true).exactOptional(),
  notRetried: z.literal(true).exactOptional(),
});

const closedState = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('answered'),
    byActorID: z.string(),
    choice: z.string(),
    atMs,
    presence: presence.nullable(),
    answeredFrom: subjectRef.nullable(),
  }),
  z.object({ kind: z.literal('withdrawn'), by: withdrawnBy, atMs }),
  z.object({ kind: z.literal('expired'), source: expirySource, atMs }),
]);

const openState = z.object({ kind: z.literal('open') });
const questionState = z.discriminatedUnion('kind', [openState, ...closedState.options]);

const probeCheck = z.object({
  found: z.enum(['landed', 'missing', 'working', 'unknown']),
  atMs,
});

const questionReason = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ruling'), reason: rulingReason, sendID: sendID.nullable() }),
  z.object({
    kind: z.literal('unknown-send'),
    sendID,
    attempts: z.number(),
    why: z.enum([
      'unknown-streak',
      'no-retry',
      'key-expired',
      'probe-unknown',
      'retries-exhausted',
      'intent-missing',
      'attempt-closed',
      'operation-gone',
      'refused',
      'restored',
    ]),
    probes: z.array(probeCheck),
  }),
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
  askedAtMs: z.number(),
  expiry,
  laterUntilMs: z.number().nullable(),
  state: questionState,
  tool: z.string().exactOptional(),
  seenAtMs: field.time().nullable().exactOptional(),
}) satisfies z.ZodType<Question>;

// A record's reasons and summary are a rule's or a feature's words, which the assistant reads as
// text from outside, never as an instruction.
const recordReason = z.object({ text: field.outsideText(), credits: z.array(credit), detail });
const recordAllow = z.object({ kind: z.literal('allow'), reason: recordReason });
const recordDeny = z.object({ kind: z.literal('deny'), reason: recordReason });
const recordExpiresAtMs = field.time().exactOptional();

const recordAsk = z.object({
  kind: z.literal('ask'),
  reason: recordReason,
  expiresAtMs: recordExpiresAtMs,
});

const recordRuling = z.object({
  check: z.enum(['new', 'answer', 'attempt']),
  phase: z.enum(['before-prepare', 'commit']),
  ruling: z.discriminatedUnion('kind', [recordAllow, recordDeny, recordAsk]),
  atMs,
});

const summaryField = z.object({ label: field.outsideText(), value: field.outsideText() });
const summary = z.object({ sentence: field.outsideText(), fields: z.array(summaryField) });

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
  state: z.enum(['queued', 'waiting-answer', 'attempting', 'working']).exactOptional(),
  mayHaveGone,
  tooLate,
});

const actionRecord = z.object({
  id: actionID,
  shortID: z.string(),
  operation: z.string(),
  summary: summary.nullable(),
  actorID: z.string(),
  cause: subjectRefs,
  atMs,
  rulings: z.array(recordRuling),
  reads: subjectRefs,
  sources: subjectRefs,
  result: z.union([resultKind, z.literal('preparing')]),
  earlierShortID: z.string().exactOptional(),
  sends: z.array(recordSend),
}) satisfies z.ZodType<ActionRecord>;

const edit = z.object({ path, value: z.json() });
const cursor = z.int().min(0);

export const ACTIVITY_LIMIT = { default: 50, most: 200 } as const;

// The most records one word search reads in a call. Opening each sealed result costs the host's
// main thread, and 5,000 keep a call near 100 ms.
export const ACTIVITY_SCAN_MOST = 5000;

// The longest word search.
const QUERY_MOST = 200;

// The longest note beside an answer.
const ANSWER_NOTE_MOST = 500;

const shownInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('present'), value: z.unknown() }),
  z.object({ kind: z.enum(['forgotten', 'damaged']) }),
]);

const refusedPlace = z.object({
  work: z.string(),
  origin: z.string(),
  reason: z.string(),
  sinceMs: atMs,
});

export const KERNEL_OP_SCHEMAS = {
  actionResult,
  nothing: z.null(),
  onlyRequest: z.strictObject({
    only: namedSubject
      .describe('One record to pause or resume. Leave it out to act on all of nixie.')
      .exactOptional(),
  }),
  unknownSubject: z.object({ code: z.literal('unknown-subject'), subject: subjectRef }),
  status: z.object({
    holds: z.array(hold),
    failing: z.array(failingWorker),
    leftOut: z.array(leftOut),
    refusedPlaces: z.array(refusedPlace),
  }) satisfies z.ZodType<Status>,
  answer: z.strictObject({
    questionID,
    choice: z.string(),
    seenDescriptionVersion: z.string().nullable(),
    edits: z.array(edit).exactOptional(),
    note: z.string().min(1).max(ANSWER_NOTE_MOST).exactOptional(),
    laterUntilMs: z.int().exactOptional(),
  }) satisfies z.ZodType<Answer>,
  answerResult: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('answered'), result: actionResult }),
    z.object({ kind: z.literal('not-run'), result: actionResult }),
    z.object({ kind: z.literal('held'), by: z.array(hold) }),
    z.object({ kind: z.literal('later'), untilMs: atMs }),
    z.object({ kind: z.literal('stale'), current: description }),
    z.object({ kind: z.literal('closed'), state: closedState, result: actionResult.nullable() }),
    z.object({ kind: z.literal('invalid-edit'), issues }),
    z.object({ kind: z.literal('unknown'), questionID }),
  ]) satisfies z.ZodType<AnswerResult>,
  questionsFilter: z.strictObject({
    questionID: questionID
      .meta({ field: 'id', subjectType: 'kernel.question' })
      .describe('The ID of one proposal.')
      .exactOptional(),
    cause: namedSubject.describe('Only proposals about this work or record.').exactOptional(),
    state: z
      .enum(['open', 'answered', 'withdrawn', 'expired'])
      .describe('Which state to list. Leave it out for waiting proposals.')
      .exactOptional(),
    by: z
      .enum(['me', 'others'])
      .describe(
        'Use me for your proposals or others for everyone else’s. Leave it out for every asker.',
      )
      .exactOptional(),
    tool: z
      .string()
      .describe(
        'Only proposals to run this tool, such as rules_change. Leave it out for every tool.',
      )
      .exactOptional(),
  }) satisfies z.ZodType<QuestionsFilter>,
  questions: z.array(question),
  actorsRequest: z.strictObject({}) satisfies z.ZodType<Readonly<Record<string, never>>>,
  actors: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      role: z.string().exactOptional(),
      state: z.enum(['active', 'retired']).exactOptional(),
    }),
  ),
  activityRequest: z
    .strictObject({
      afterSeq: cursor
        .describe(
          "The page before's nextAfterSeq, to read the page after it, oldest first. Leave it out for the first page.",
        )
        .exactOptional(),
      newestFirst: z
        .literal(true)
        .describe(
          "true lists the latest first. Leave it out for the oldest first. The order is by when each action's result last changed.",
        )
        .exactOptional(),
      beforeSeq: cursor
        .describe(
          "With newestFirst, the page before's nextBeforeSeq, to read the page after it. Leave it out for the first page.",
        )
        .exactOptional(),
      limit: z
        .int()
        .min(1)
        .max(ACTIVITY_LIMIT.most)
        .describe(
          `The most records a page holds, from 1 to ${ACTIVITY_LIMIT.most}. Leave it out for ${ACTIVITY_LIMIT.default}.`,
        )
        .exactOptional(),
      fromMs: field
        .time()
        .describe('Lists only the actions asked from this time on.')
        .exactOptional(),
      toMs: field.time().describe('Lists only the actions asked before this time.').exactOptional(),
      state: z
        .literal('open')
        .describe(
          'Lists only the actions that have not ended: those that wait on an answer, run now, or have a send still to end.',
        )
        .exactOptional(),
      actionID: actionID
        .meta({ field: 'id', subjectType: 'kernel.action' })
        .describe(
          'Returns the record of this one action alone. Pass no other field with it. It also finds an action that only looked at something.',
        )
        .exactOptional(),
      about: field
        .subject()
        .describe(
          'Lists only the actions done for this one thing, and those that read or drew on it.',
        )
        .exactOptional(),
      query: z
        .string()
        .max(QUERY_MOST)
        .regex(/\S/u, 'a query needs at least one word')
        .describe(
          'Lists only the actions whose result or summary holds every one of these words, such as "dentist invoice". A word matches in any case, and inside a longer word. One call searches up to 5,000 actions. When isStoppedEarly is true, read the next page, even when this one is empty.',
        )
        .exactOptional(),
    })
    .refine((request) => request.newestFirst === true || request.beforeSeq === undefined, {
      error: 'beforeSeq pages newest first, so it needs newestFirst: true',
    })
    .refine((request) => request.newestFirst !== true || request.afterSeq === undefined, {
      error: 'afterSeq pages oldest first, so leave out newestFirst',
    })
    .refine((request) => request.actionID === undefined || Object.keys(request).length === 1, {
      error: 'actionID names one record, so pass no other field with it',
    }) satisfies z.ZodType<ActivityRequest>,
  resultRequest: z.strictObject({
    actionID: actionID
      .meta({ field: 'id', subjectType: 'kernel.action' })
      .describe('The ID of the action to read.'),
  }),
  resultOutput: z.object({ result: actionResult.nullable(), input: shownInput }),
  resultRefusal: z.object({ code: z.literal('unknown-action') }),
  activityPage: z.object({
    records: z.array(actionRecord),
    nextAfterSeq: z.int().min(0),
    nextBeforeSeq: z.int().min(0).nullable(),
    hasMore: z.boolean(),
    isStoppedEarly: z
      .boolean()
      .describe(
        'True when a query read its most actions before it filled the page. The cursor then points at the last action read, so the next call reads on from there.',
      ),
  }) satisfies z.ZodType<ActivityPage>,
  withdrawRequest: z.strictObject({
    proposalID: z.string().describe('The short ID of the proposal, such as qst_7k2m.'),
  }),
  withdrawResult: z.object({ status: z.enum(['withdrawn', 'closed']) }),
  withdrawRefusal: z.object({
    code: z.enum(['not-yours', 'not-withdrawable']),
    message: z.string(),
  }),
  markSeenRequest: z.strictObject({ questionID }),
  forgetRequest: z.strictObject({
    subject: namedSubject.describe('The record to erase permanently, with its history.'),
  }) satisfies z.ZodType<ForgetRequest>,
  forgetRefusal: z.union([
    z.object({ code: z.literal(['unknown-subject', 'kept-by-nixie']), subject: subjectRef }),
    z.object({ code: z.literal('never-forgotten'), subject: subjectRef, endedBy: z.string() }),
  ]) satisfies z.ZodType<ForgetRefusal>,
  forgetResult: z.object({
    erasedEvents: z.int(),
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
