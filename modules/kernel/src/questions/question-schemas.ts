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
const isPrivate = z.literal(true).exactOptional();

const field = z.union([
  z.object({ label, value: z.string(), edit: fieldEdit.exactOptional(), isPrivate }),
  z.object({ label, edit: fieldEdit, isPrivate }),
  z.object({ label, html: z.string(), isPrivate }),
  z.object({ label, file: subjectRef, point, isPrivate }),
  z.object({ label, isPrivate: z.literal(true) }),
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
  answeredFrom: subjectRef,
  sendID,

  // The part of a reason that holds only IDs, versions and counts, kept in the clear so it outlives
  // a forget; a ruling's text and detail stay sealed in the raised event.
  clearReason: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ruling'), credits: z.array(credit), sendID: sendID.nullable() }),
    z.object({
      kind: z.literal('unknown-send'),
      sendID,
      attempts: z.number(),
      why: unknownReason,
      probes: z.array(probeCheck),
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
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}
