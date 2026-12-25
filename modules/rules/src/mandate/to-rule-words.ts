import type { z } from 'zod';
import type { ruleWordsSchema } from '../schema/constants.ts';
import { renderCondition } from './render-condition.ts';
import { renderRuleWords } from './render-rule-words.ts';
import type { WordedRule } from './render-rule-words.ts';

export type RuleWords = z.output<typeof ruleWordsSchema>;

export interface RuleWordsOptions {
  readonly zone: string;

  // the actor that wrote the rule, and the ID of the one that is you
  readonly writerID: string;
  readonly you: string;
}

// A rule in words, and for a rule with a condition, its note and who wrote it, the condition in words
// and the raw CEL. A condition that fails its check reads as the fault.
export function toRuleWords(
  rule: WordedRule & { readonly note?: string | undefined },
  options: RuleWordsOptions,
): RuleWords {
  const words = renderRuleWords(rule, options.zone, 'marked');

  if (rule.condition === undefined) {
    return { words };
  }

  return {
    words,
    condition: {
      note: rule.note ?? '',
      noteBy: options.writerID === options.you ? 'you' : 'nixie',
      words: renderCondition({ condition: rule.condition, note: rule.note }),
      cel: rule.condition,
    },
  };
}
