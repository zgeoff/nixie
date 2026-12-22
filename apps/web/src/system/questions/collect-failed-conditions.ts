import { pickField } from '../utils/pick-field.ts';
import type { Question } from './types.ts';

export interface FailedCondition {
  readonly rule: string;
  readonly code: string;
}

// Each rule whose condition failed while nixie ruled on the action, by the rule's name.
export function collectFailedConditions(question: Question): readonly FailedCondition[] {
  const reason = question.reason;
  const detail = reason.kind === 'ruling' ? reason.reason.detail : undefined;
  const errors = pickField(detail, 'conditionErrors');
  const entries: readonly unknown[] = Array.isArray(errors) ? errors : [];

  return entries.flatMap((entry) => {
    const rule = pickField(entry, 'rule');
    const code = pickField(entry, 'code');

    return typeof rule === 'string' && typeof code === 'string' ? [{ rule, code }] : [];
  });
}
