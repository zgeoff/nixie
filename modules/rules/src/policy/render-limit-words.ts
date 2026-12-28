import type { Actor } from '@heynixie/kernel';
import { renderCondition } from '../mandate/render-condition.ts';
import { renderMisleadingMarks } from '../mandate/render-misleading-marks.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { RuleBody, UseNames } from '../types.ts';

interface LimitWordsOptions {
  // the one the rule holds back
  readonly actor: Pick<Actor, 'id' | 'label'>;
  readonly zone: string;
  readonly names: UseNames;
}

// A rule that holds an actor back, as a card shows it: its words, then its condition reading the
// actor by label, never by ID.
export function renderLimitWords(body: RuleBody, options: LimitWordsOptions): string {
  const words = renderRuleWords(body, options.zone, 'plain', options.names);
  const condition = body.condition;

  if (condition === undefined) {
    return words;
  }

  const read = renderCondition({ condition, note: body.note }).replaceAll(
    options.actor.id,
    options.actor.label,
  );

  return `${words} Condition: ${renderMisleadingMarks(read)}`;
}
