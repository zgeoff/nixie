import type { InputOf } from '@heynixie/contract';

export type RuleInput = NonNullable<InputOf<'rules.change'>['body']>;

export type RuleCheck = NonNullable<RuleInput['checks']>[number];

// An agent that the form offers a rule to be for.
export interface AgentChoice {
  // the ID that a rule names it by, and its full ID, which a rule may hold in its place
  readonly id: string;
  readonly agentID: string;
  readonly name: string;
}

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
  readonly ruling: RuleInput['ruling'];

  // the listed agents that the rule is for, as the rule holds them; none means any caller
  readonly agents: readonly string[];
  readonly effects: string;

  // a kind and a place, a kind alone for any place of it, or nowhere
  readonly places: string;
  readonly changesData?: boolean | undefined;
  readonly undoable?: boolean | undefined;
  readonly widensAccess?: boolean | undefined;

  // A type, a type with an ID, or an ID by itself when the type is known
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
