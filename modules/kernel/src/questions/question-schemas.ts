import { z } from 'zod';
import type { ActionID, QuestionID, SendID } from '../types.ts';

const subjectType = z.templateLiteral([z.string(), '.', z.string()]);
const subjectRef = z.object({ type: subjectType, id: z.string() });
const sendID = z.custom<SendID>(isNonEmptyString);
const credit = z.object({ item: subjectRef, version: z.number() });
const detail = z.json().exactOptional();
const pathPart = z.union([z.string(), z.number()]);
const path = z.array(pathPart);
const editSchema = z.record(z.string(), z.unknown());
const clears = z.array(path).exactOptional();

const fieldEdit = z.union([
  z.object({ path, clears, kind: z.enum(['text', 'time', 'list']) }),
  z.object({ path, clears, kind: z.literal('schema'), schema: editSchema }),
]);

const label = z.string();
const point = z.object({ x: z.number(), y: z.number() }).exactOptional();

// A kept file line holds only the file and its point: its name and type are read in on each list.
const field = z.union([
  z.object({ label, value: z.string(), edit: fieldEdit.exactOptional() }),
  z.object({ label, edit: fieldEdit }),
  z.object({ label, html: z.string() }),
  z.object({ label, file: subjectRef, point }),
]);

const unknownReason = z.enum([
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
]);

const probeCheck = z.object({
  found: z.enum(['landed', 'missing', 'working', 'unknown']),
  atMs: z.number(),
});

const takesEdits = z.boolean().exactOptional();

// Kernel tables keep these values as JSON text that only the kernel writes; each read parses them
// back into their types.
export const QUESTION_SCHEMAS = {
  actionID: z.custom<ActionID>(isNonEmptyString),
  questionID: z.custom<QuestionID>(isNonEmptyString),
  uses: z.array(subjectRef),
  sendID,

  // The part of a reason that holds only IDs, versions and counts, kept in the clear so it outlives
  // a forget; a ruling's text and detail stay sealed in the raised event.
  clearReason: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ruling'), credits: z.array(credit), sendID: sendID.nullable() }),
    z.object({
      kind: z.literal('unknown-send'),
      sendID,
      attempts: z.number(),

      // An older question kept neither, and its send's own record still says both.
      why: unknownReason.exactOptional(),
      probes: z.array(probeCheck).exactOptional(),
    }),
  ]),
  sealedReason: z.object({ text: z.string(), detail }),
  choices: z.array(z.object({ choice: z.string(), label: z.string(), takesEdits })),
  description: z.object({
    sentence: z.string(),
    fields: z.array(field),
    approvingChangesNothing: z.literal(true).exactOptional(),
  }),
  presence: z.object({ transport: z.string(), evidence: z.json() }).nullable(),
  withdrawnBy: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('stop'), cause: subjectRef }),
    z.object({ kind: z.literal('forget'), subject: subjectRef }),
    z.object({ kind: z.literal('asker') }),
    z.object({ kind: z.literal('changed'), subject: subjectRef }),
  ]),
  raisedClear: z.object({
    actionID: z.string(),
    reason: z.enum(['ruling', 'unknown-send']),
    reasonJSON: z.string(),
    sendID: z.string().nullable(),
    choicesJSON: z.string(),
    expiresAtMs: z.number().nullable(),
    expirySource: z.enum(['operation', 'policy']).nullable(),
    descriptionVersion: z.string().nullable(),
    uses: z.array(subjectRef).exactOptional(),

    // The operation's own deadline, which the expiry may come before, and which putting the
    // question off never moves.
    deadlineMs: z.number().nullable().exactOptional(),
  }),
  laterClear: z.object({
    untilMs: z.number(),
    expiresAtMs: z.number().nullable(),
    expirySource: z.enum(['operation', 'policy']).nullable(),
  }),

  droppedClear: z.object({
    // The time an open question has to answer again. An event with none leaves the time as it was.
    reopened: z
      .object({
        atMs: z.number(),
        expiresAtMs: z.number().nullable(),
        expirySource: z.enum(['operation', 'policy']).nullable(),
      })
      .exactOptional(),
  }),
  laterPayload: z.object({ note: z.string().exactOptional() }),
  seenClear: z.object({ atMs: z.number() }),
  raisedPayload: z.object({
    descriptionJSON: z.string().exactOptional(),
    reasonJSON: z.string().exactOptional(),
  }),
  answeredClear: z.object({
    choice: z.string(),
    byActorID: z.string(),
    presenceJSON: z.string(),

    // When the user gave the answer, for one that was held until its work went on. Left out for an
    // answer that was recorded as the user gave it.
    givenAtMs: z.number().exactOptional(),
  }),
  expiredClear: z.object({ source: z.enum(['operation', 'policy']) }),
  withdrawnClear: z.object({ byJSON: z.string() }),
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}
