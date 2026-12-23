import { match } from 'ts-pattern';
import type { ActionFacts } from '../../kernel-parts.ts';
import type { SendChecks } from '../../sends/steps/read-send-checks.ts';
import type { Question, QuestionState } from '../../types.ts';
import { QUESTION_SCHEMAS } from '../question-schemas.ts';
import type { QuestionRow, RaisedText } from '../types.ts';
import { buildQuestionReason } from './build-question-reason.ts';
import { parseJSONText } from './parse-json-text.ts';

export interface RecordedReason {
  readonly raised: RaisedText;

  // What nixie did to find out whether a send happened, or null for any other question.
  readonly checks: SendChecks | null;
}

export function buildQuestion(
  row: QuestionRow,
  action: ActionFacts,
  description: Question['description'],
  recorded: RecordedReason,
): Question {
  return {
    id: QUESTION_SCHEMAS.questionID.parse(row.question_id),
    shortID: row.short_id,
    actionID: QUESTION_SCHEMAS.actionID.parse(row.action_id),
    operation: action.operation,
    actorID: action.actorID,
    cause: action.cause,
    reason: buildQuestionReason(row, recorded.raised, recorded.checks),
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
