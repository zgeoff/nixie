import type { InputOf } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import type { Question } from './types.ts';

export type RuleOffer = Extract<InputOf<'rules.change'>, { kind: 'write' }>['body'];

// The rule that the question's ruling offers to save, or null. The rules feature wrote it and checks it
// again when it is saved.
export function findRuleOffer(reason: Question['reason']): RuleOffer | null {
  const detail = reason.kind === 'ruling' ? reason.reason.detail : undefined;

  return isRecord(detail) && isRuleOffer(detail['always']) ? detail['always'] : null;
}

function isRuleOffer(value: unknown): value is RuleOffer {
  return isRecord(value) && typeof value['name'] === 'string' && value['ruling'] === 'allow';
}
