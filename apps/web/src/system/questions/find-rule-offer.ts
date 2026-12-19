import type { InputOf } from '@heynixie/contract';
import type { Question } from './types.ts';

export type RuleOffer = Extract<InputOf<'rules.change'>, { kind: 'write' }>['body'];

// The rule that the question's ruling offers to save, or null. The rules feature wrote it and checks it
// again when it is saved.
export function findRuleOffer(reason: Question['reason']): RuleOffer | null {
  const detail = reason.kind === 'ruling' ? reason.reason.detail : undefined;

  return isOffering(detail) ? detail.always : null;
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
