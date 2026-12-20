import type { InputOf } from '@heynixie/contract';
import type { FieldChange } from './collect-edits.ts';
import type { Question } from './types.ts';

export type RuleOffer = Extract<InputOf<'rules.change'>, { kind: 'write' }>['body'];

// The rule that the question's ruling offers to save beside an approval, or null. The rule pins the
// action as nixie asked about it, so an edited card offers none. The rules feature wrote the rule and
// checks it again when it is saved.
export function findRuleOffer(question: Question, edits: readonly FieldChange[]): RuleOffer | null {
  const reason = question.reason;
  const detail = reason.kind === 'ruling' ? reason.reason.detail : undefined;
  const isApprovable = question.choices.some((choice) => choice.choice === 'approve');

  return edits.length === 0 && isApprovable && isOffering(detail) ? detail.always : null;
}

function isOffering(detail: unknown): detail is { readonly always: RuleOffer } {
  const always: unknown =
    typeof detail === 'object' && detail !== null && 'always' in detail ? detail.always : null;

  return (
    typeof always === 'object' &&
    always !== null &&
    'name' in always &&
    typeof always.name === 'string' &&
    'ruling' in always &&
    always.ruling === 'allow'
  );
}
