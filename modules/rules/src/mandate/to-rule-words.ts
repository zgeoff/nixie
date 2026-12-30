import type { z } from 'zod';
import type { ruleWordsSchema } from '../schema/constants.ts';
import type { Callers, NoteWriter, UseNames } from '../types.ts';
import { renderCondition } from './render-condition.ts';
import { renderRuleWords } from './render-rule-words.ts';
import type { WordedRule } from './render-rule-words.ts';

export type RuleWords = z.output<typeof ruleWordsSchema>;

export interface RuleWordsOptions {
  readonly zone: string;

  // who wrote the note, or undefined for a rule without one
  readonly noteBy: NoteWriter | undefined;
  readonly names: UseNames;
  readonly callers: Callers;
}

// A rule in words, and for a rule with a condition, its note and who wrote it, the condition in words
// and the raw CEL. A condition that fails its check reads as the fault.
export function toRuleWords(
  rule: WordedRule & { readonly note?: string | undefined },
  options: RuleWordsOptions,
): RuleWords {
  const words = renderRuleWords(rule, { ...options, wording: 'marked' });

  if (rule.condition === undefined) {
    return { words };
  }

  return {
    words,
    condition: {
      note: rule.note ?? '',
      noteBy: options.noteBy ?? 'nixie',
      words: renderCondition({ condition: rule.condition, note: rule.note }),
      cel: rule.condition,
    },
  };
}
