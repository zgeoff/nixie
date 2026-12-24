import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import { HELD_ANSWER_DROPPED } from '../holds/constants.ts';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const expirySource = z.enum(['operation', 'policy']);

const clears = {
  'kernel.question-raised': z.object({
    actionID: z.string(),
    reason: z.enum(['ruling', 'unknown-send']),
    reasonJSON: z.string(),
    sendID: z.string().nullable(),
    choicesJSON: z.string(),
    expiresAtMs: z.number().nullable(),
    expirySource: expirySource.nullable(),
    descriptionVersion: z.string().nullable(),
    uses: z.array(subjectRef).exactOptional(),

    // The operation's own deadline, which the expiry may come before, and which putting the
    // question off never moves.
    deadlineMs: z.number().nullable(),
  }),
  'kernel.question-answered': z.object({
    choice: z.string(),
    byActorID: z.string(),
    presenceJSON: z.string(),

    // What the work that answered was done in, such as a session. Left out for work with no cause.
    from: subjectRef.exactOptional(),

    // When the user gave the answer, for one that was held until its work went on. Left out for an
    // answer that was recorded as the user gave it.
    givenAtMs: z.number().exactOptional(),
  }),
  'kernel.question-expired': z.object({ source: expirySource }),
  'kernel.question-withdrawn': z.object({ byJSON: z.string() }),
  'kernel.question-put-off': z.object({
    untilMs: z.number(),
    expiresAtMs: z.number().nullable(),
    expirySource: expirySource.nullable(),
  }),
  'kernel.question-seen': z.object({ atMs: z.number() }),
  [HELD_ANSWER_DROPPED]: z.object({
    // The time an open question has to answer again. An event with none leaves the time as it was.
    reopened: z
      .object({
        atMs: z.number(),
        expiresAtMs: z.number().nullable(),
        expirySource: expirySource.nullable(),
      })
      .exactOptional(),
  }),
};

export type QuestionClears = {
  readonly [Kind in keyof typeof clears]: z.output<(typeof clears)[Kind]>;
};

const readers: { readonly [Kind in keyof QuestionClears]: z.ZodType<QuestionClears[Kind]> } =
  clears;

// The one reader of the clear fields of each question event, and of a held answer that was dropped.
export function parseQuestionClear<Kind extends keyof QuestionClears>(
  kind: Kind,
  clear: unknown,
): QuestionClears[Kind] {
  return parseStored(kind, readers[kind], clear);
}
