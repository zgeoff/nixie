import { checkCondition } from '../condition/check-condition.ts';
import { renderConditionWords } from '../condition/render-condition-words.ts';

interface ConditionedRule {
  readonly condition: string;
  readonly note?: string | undefined;
}

// A rule's condition in words. A condition that fails its check reads as the fault.
export function renderCondition(rule: ConditionedRule): string {
  const checked = checkCondition({ cel: rule.condition, note: rule.note });

  return checked.ok
    ? renderConditionWords(checked.view)
    : `it can't be checked (${checked.fault}: ${checked.detail})`;
}
