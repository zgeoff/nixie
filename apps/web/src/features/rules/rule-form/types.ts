import type { InputOf } from '@heynixie/contract';

export type RuleBody = NonNullable<InputOf<'rules.change'>['body']>;

export type RuleCheck = NonNullable<RuleBody['checks']>[number];

export interface CheckDraft {
  readonly arg: string;
  readonly op: RuleCheck['op'];

  // the text of the value; an `in` check lists its values one to a line, and `left-out` has none
  readonly value: string;

  // the check as the rule held it, so text you left alone keeps its type
  readonly original?: RuleCheck;
}

// A rule as the form holds it. A field that lists things is text, one to a line.
export interface RuleDraft {
  readonly name: string;
  readonly ruling: RuleBody['ruling'];
  readonly effects: string;

  // a kind and a place, a kind alone for any place of it, or nowhere
  readonly places: string;

  // a type such as tasks.run, one task's ID, or any other type and an ID
  readonly partOf: string;

  // the most it may cost, in dollars
  readonly price: string;

  // when the rule ends, as a date and time picker holds it, on the clock of nixie's zone
  readonly ends: string;
  readonly checks: readonly CheckDraft[];
  readonly note: string;

  // every field with no input of its own, as a JSON object
  readonly rest: string;
}
