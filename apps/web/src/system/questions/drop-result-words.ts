import { match } from 'ts-pattern';
import type { AnsweredResult } from './types.ts';

// How an approved action ended, without the reason it gave, which can quote what was forgotten.
export function dropResultWords(result: AnsweredResult): AnsweredResult {
  return match(result)
    .returnType<AnsweredResult>()
    .with({ kind: 'failed' }, (failed) => ({ ...failed, reason: '' }))
    .with({ kind: 'invalid' }, (invalid) => ({ ...invalid, issues: [] }))
    .with({ kind: 'refused' }, (refused) => ({
      kind: 'refused',
      actionID: refused.actionID,
      refusal: null,
    }))
    .with({ kind: 'denied' }, (denied) => ({ ...denied, reason: { text: '', credits: [] } }))
    .with({ kind: 'sent', outcome: { kind: 'failed' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, reason: '' },
    }))
    .otherwise((wordless) => wordless);
}
