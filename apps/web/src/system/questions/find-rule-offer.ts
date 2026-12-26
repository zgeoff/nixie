import type { InputOf } from '@heynixie/contract';
import { pickField } from '../utils/pick-field.ts';
import type { FieldChange } from './collect-edits.ts';
import type { Question } from './types.ts';

// oxlint-disable-next-line nixie/declared-names -- a ruling offers the rule as plain data, and its type is the one that saving it takes
export type OfferedRule = NonNullable<InputOf<'rules.change'>['body']>;

export interface RuleOffer {
  // the rule to save, exactly as nixie offered it
  readonly rule: OfferedRule;

  // the rule in words, as the rules wrote it
  readonly words: string;
}

// An offered rule once it is saved.
export interface SavedRule {
  readonly rule: string;
  readonly version: number;
  readonly body: OfferedRule;

  // the rule as the card offered it
  readonly words: string;
}

// The rule that the question's ruling offers to save beside an approval, or null. The rule pins the
// action as nixie asked about it, so an edited card offers none, and a rule with no words to show
// is never offered. The rules feature checks the rule again when it is saved.
export function findRuleOffer(question: Question, edits: readonly FieldChange[]): RuleOffer | null {
  const reason = question.reason;
  const detail = reason.kind === 'ruling' ? reason.reason.detail : undefined;
  const rule = pickField(detail, 'always');
  const words = pickField(detail, 'alwaysWords');
  const isApprovable = question.choices.some((choice) => choice.choice === 'approve');

  return edits.length === 0 && isApprovable && isOfferedRule(rule) && typeof words === 'string'
    ? { rule, words }
    : null;
}

function isOfferedRule(rule: unknown): rule is OfferedRule {
  return typeof pickField(rule, 'name') === 'string' && pickField(rule, 'ruling') === 'allow';
}
