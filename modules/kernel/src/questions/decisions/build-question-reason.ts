import { match } from 'ts-pattern';
import type { QuestionReason } from '../../types.ts';
import { QUESTION_SCHEMAS } from '../question-schemas.ts';
import type { QuestionRow, RaisedText } from '../types.ts';
import { parseJSONText } from './parse-json-text.ts';

const ERASED_REASON = 'The reason was erased with the action.';
const UNREADABLE_REASON = 'The reason could not be read.';

// A ruling's words stay sealed in the event that raised the question, so a forget that erased it
// leaves only the credits. A row or payload of a shape this kernel never writes, such as a store's
// from before the words were sealed, reads as a reason that could not be read.
export function buildQuestionReason(row: QuestionRow, raised: RaisedText): QuestionReason {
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

  const sealed = match(raised)
    .with({ kind: 'present' }, (present) =>
      present.reasonJSON === undefined
        ? null
        : parseJSONText(present.reasonJSON, QUESTION_SCHEMAS.sealedReason),
    )
    .with({ kind: 'erased' }, () => ({ text: ERASED_REASON }))
    .with({ kind: 'unreadable' }, () => null)
    .exhaustive();

  return {
    kind: 'ruling',
    reason: { ...(sealed ?? { text: UNREADABLE_REASON }), credits: clear.credits },
    sendID: clear.sendID,
  };
}
