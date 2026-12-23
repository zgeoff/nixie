import { match } from 'ts-pattern';
import type { SendChecks } from '../../sends/steps/read-send-checks.ts';
import type { QuestionReason } from '../../types.ts';
import { QUESTION_SCHEMAS } from '../question-schemas.ts';
import type { QuestionRow, RaisedText } from '../types.ts';
import { parseJSONText } from './parse-json-text.ts';

const ERASED_REASON = 'The reason was erased with the action.';
const UNREADABLE_REASON = 'The reason could not be read.';

// A ruling's words stay sealed in the event that raised the question, so a forget that erased it
// leaves only the credits. A row or payload of a shape this kernel never writes, such as a store's
// from before the words were sealed, reads as a reason that could not be read.
export function buildQuestionReason(
  row: QuestionRow,
  raised: RaisedText,
  checks: SendChecks | null,
): QuestionReason {
  const clear = parseJSONText(row.reason_json, QUESTION_SCHEMAS.clearReason);

  if (clear === null) {
    return {
      kind: 'ruling',
      reason: { text: UNREADABLE_REASON, credits: [] },
      sendID: QUESTION_SCHEMAS.sendID.nullable().parse(row.send_id),
    };
  }

  // An older question kept neither why nor the checks, and the send's own record holds both.
  if (clear.kind === 'unknown-send') {
    return {
      kind: clear.kind,
      sendID: clear.sendID,
      attempts: clear.attempts,
      why: clear.why ?? checks?.why ?? 'probe-unknown',
      probes: clear.probes ?? checks?.probes ?? [],
    };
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
