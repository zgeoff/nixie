import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ActionView } from '../../kernel-parts.ts';
import type { Question, QuestionReason, QuestionState } from '../../types.ts';
import { QUESTION_SCHEMAS } from '../question-schemas.ts';
import type { QuestionRow } from '../types.ts';

// What the event that raised a question still holds of its sealed payload.
export type RaisedText =
  | {
      readonly kind: 'present';
      readonly reasonJSON: string | undefined;
      readonly descriptionJSON: string | undefined;
    }
  | { readonly kind: 'erased' }
  | { readonly kind: 'unreadable' };

export function buildQuestion(
  row: QuestionRow,
  action: ActionView,
  description: Question['description'],
  raised: RaisedText,
): Question {
  return {
    id: QUESTION_SCHEMAS.questionID.parse(row.question_id),
    shortID: row.short_id,
    actionID: action.id,
    operation: action.operation,
    actorID: action.actor.id,
    cause: action.cause,
    reason: buildQuestionReason(row, raised),
    choices: QUESTION_SCHEMAS.choices.parse(JSON.parse(row.choices_json)),
    description,
    raisedAtMs: row.raised_at_ms,
    expiry:
      row.expires_at_ms === null || row.expiry_source === null
        ? null
        : { atMs: row.expires_at_ms, source: row.expiry_source },
    laterUntilMs: row.later_until_ms,
    state: buildQuestionState(row),
  };
}

export function buildQuestionState(row: QuestionRow): QuestionState<string> {
  const atMs = row.closed_at_ms ?? row.raised_at_ms;

  return match(row.state)
    .with('open', () => ({ kind: 'open' }) as const)
    .with('answered', () => ({
      kind: 'answered' as const,
      byActorID: row.answered_by ?? '',
      choice: row.choice ?? '',
      atMs,
      presence: QUESTION_SCHEMAS.presence.parse(JSON.parse(row.answered_presence_json ?? 'null')),
    }))
    .with('withdrawn', () => ({
      kind: 'withdrawn' as const,
      by: QUESTION_SCHEMAS.withdrawnBy.parse(JSON.parse(row.withdrawn_by_json ?? 'null')),
      atMs,
    }))
    .with('expired', () => ({
      kind: 'expired' as const,
      source: row.expiry_source ?? 'operation',
      atMs,
    }))
    .exhaustive();
}

const ERASED_REASON = 'The reason was erased with the action.';
const UNREADABLE_REASON = 'The reason could not be read.';

// A ruling's words stay sealed in the event that raised the question, so a forget that erased it
// leaves only the credits. A row or payload of a shape this kernel never writes, such as a store's
// from before the words were sealed, reads as a reason that could not be read.
function buildQuestionReason(row: QuestionRow, raised: RaisedText): QuestionReason {
  const clear = parseJSONText(row.reason_json, QUESTION_SCHEMAS.clearReason);

  if (clear === null) {
    return {
      kind: 'ruling',
      reason: { text: UNREADABLE_REASON, credits: [] },
      sendID: QUESTION_SCHEMAS.sendID.nullable().parse(row.send_id),
    };
  }

  if (clear.kind === 'unknown-send') {
    return clear;
  }

  const sealed = pickRaisedReason(raised);

  if (clear.kind === 'refused-send') {
    return { ...clear, refusal: (sealed ?? { text: UNREADABLE_REASON }).text };
  }

  return {
    kind: 'ruling',
    reason: { ...(sealed ?? { text: UNREADABLE_REASON }), credits: clear.credits },
    sendID: clear.sendID,
  };
}

// The words a ruling or a refusal sealed in the event that raised the question, or null when they
// can't be read.
export function pickRaisedReason(
  raised: RaisedText,
): z.infer<typeof QUESTION_SCHEMAS.sealedReason> | null {
  return match(raised)
    .with({ kind: 'present' }, (present) =>
      present.reasonJSON === undefined
        ? null
        : parseJSONText(present.reasonJSON, QUESTION_SCHEMAS.sealedReason),
    )
    .with({ kind: 'erased' }, () => ({ text: ERASED_REASON }))
    .with({ kind: 'unreadable' }, () => null)
    .exhaustive();
}

// A closed question keeps the description it was raised with, which reads as failed once a forget
// erased the event that held it.
export function buildStoredDescription(
  row: QuestionRow,
  raised: RaisedText,
): Question['description'] {
  const value =
    raised.kind === 'present' && raised.descriptionJSON !== undefined
      ? parseJSONText(raised.descriptionJSON, QUESTION_SCHEMAS.description)
      : null;

  return value === null || row.description_version === null
    ? { kind: 'failed' }
    : { kind: 'drawn', value, version: row.description_version };
}

function parseJSONText<T>(text: string, schema: z.ZodType<T>): T | null {
  const parsed = z
    .string()
    .transform((json, ctx) => {
      try {
        const value: unknown = JSON.parse(json);

        return value;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'the text is not JSON' });

        return z.NEVER;
      }
    })
    .pipe(schema)
    .safeParse(text);

  return parsed.success ? parsed.data : null;
}
