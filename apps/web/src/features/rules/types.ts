import type { InputOf, OutputOf } from '@heynixie/contract';

export type ListedRule = OutputOf<'rules.list'>[number];

export type RuleBody = InputOf<'rules.test'>['draft']['body'];

export type TestInput = InputOf<'rules.test'>;

export type Tested = OutputOf<'rules.test'>['current'];
