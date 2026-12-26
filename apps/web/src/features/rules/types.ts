import type { InputOf, OutputOf } from '@heynixie/contract';

export type ListedRule = OutputOf<'rules.list'>[number];

export type RuleWords = NonNullable<ListedRule['words']>;

export type ListedMandate = OutputOf<'rules.list-standing'>['mandates'][number];

export type MandateInput = InputOf<'rules.propose-mandate'>;

export type TestInput = InputOf<'rules.test'>;

export type Tested = OutputOf<'rules.test'>['current'];

export type StartedMandate = OutputOf<'rules.propose-mandate'>;
