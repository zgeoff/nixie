import { checkCondition } from '../condition/check-condition.ts';
import { renderConditionWords } from '../condition/render-condition-words.ts';
import { renderRuleWords } from './render-rule-words.ts';
import type { RuleWording, WordedRule } from './render-rule-words.ts';

export interface RuleWords {
  readonly words: string;
  readonly condition?: { readonly note: string; readonly words: string; readonly cel: string };
}

// A rule in words, and for a rule with a condition, its note, the condition in words and the raw
// CEL. A condition that fails its check reads as the fault.
export function toRuleWords(
  rule: WordedRule & { readonly note?: string | undefined },
  zone: string,
  wording: RuleWording = 'marked',
): RuleWords {
  const words = renderRuleWords(rule, zone, wording);

  if (rule.condition === undefined) {
    return { words };
  }

  const checked = checkCondition({ cel: rule.condition, note: rule.note });

  const conditionWords = checked.ok
    ? renderConditionWords(checked.view)
    : `it can't be checked (${checked.fault}: ${checked.detail})`;

  return {
    words,
    condition: { note: rule.note ?? '', words: conditionWords, cel: rule.condition },
  };
}
