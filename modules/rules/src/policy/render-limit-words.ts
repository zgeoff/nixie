import { renderCondition } from '../mandate/render-condition.ts';
import { renderMisleadingMarks } from '../mandate/render-misleading-marks.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { RuleBody, UseNames } from '../types.ts';

interface LimitWordsOptions {
  readonly zone: string;
  readonly names: UseNames;
}

// A rule that holds an actor back, as a card shows it: its words, then its condition. It names no
// caller, because it is worded as it holds that one.
export function renderLimitWords(body: RuleBody, options: LimitWordsOptions): string {
  const callers = { agents: [], system: [] };
  const words = renderRuleWords(body, { ...options, wording: 'plain', callers });
  const condition = body.condition;

  if (condition === undefined) {
    return words;
  }

  const read = renderCondition({ condition, note: body.note });

  return `${words} Condition: ${renderMisleadingMarks(read)}`;
}
