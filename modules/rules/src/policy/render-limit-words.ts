import type { Actor } from '@heynixie/kernel';
import { renderCondition } from '../mandate/render-condition.ts';
import { renderMisleadingMarks } from '../mandate/render-misleading-marks.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { RuleBody, UseNames } from '../types.ts';

interface LimitWording {
  // The actor that the rule names, whose ID in a condition reads as its label.
  readonly actor: Pick<Actor, 'id' | 'label'>;
  readonly zone: string;
  readonly names: UseNames;
}

// A rule that holds an actor back, as plain words for a card, with its condition written out.
export function renderLimitWords(body: RuleBody, wording: LimitWording): string {
  const words = renderRuleWords(body, wording.zone, 'plain', wording.names);
  const condition = body.condition;

  if (condition === undefined) {
    return words;
  }

  const read = renderCondition({ condition, note: body.note }).replaceAll(
    wording.actor.id,
    wording.actor.label,
  );

  return `${words} Condition: ${renderMisleadingMarks(read)}`;
}
