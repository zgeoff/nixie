import type { SubjectRef } from '@heynixie/kernel';
import type { z } from 'zod';
import type { matchFieldsSchema, ruleBodySchema } from './schema/rule-body-schema.ts';

export type RuleBody = z.output<typeof ruleBodySchema>;

export type MatchFields = z.output<typeof matchFieldsSchema>;

export type RuleCheck = NonNullable<MatchFields['checks']>[number];

export type RulingKind = RuleBody['ruling'];

// match: the rule applies; error: it might apply and can't be checked, so the action asks.
export type RuleMatch = 'match' | 'miss' | 'error';

// One rule in force, as the policy reads it.
export interface StoredRule {
  readonly item: SubjectRef;
  readonly shortID: string;
  readonly version: number;
  readonly atMs: number;

  // when the rule last changed in any way, a restore included, for the latest-word check
  readonly changedAtMs: number;
  readonly body: RuleBody | null;

  // what the client shows about the rule: an effect name no feature has, or a condition that fails its check
  readonly issues: readonly string[];
}

// A place an action reaches. lists names each of the distribution's lists that holds it, such as @known.
export interface RuledPlace {
  readonly kind: string;
  readonly id: string;
  readonly lists?: readonly string[];
}

// One action as the rules read it.
export interface RuledAction {
  readonly operation: string;
  readonly actorID: string;
  readonly effects: readonly string[];
  readonly cause: readonly SubjectRef[];
  readonly impact: {
    readonly changesData: boolean;
    readonly undoable: boolean;
    readonly widensAccess: boolean;
    readonly destinations: readonly RuledPlace[];
    readonly uses?: readonly SubjectRef[] | undefined;
    readonly price?: number | null | undefined;
  };
  readonly input: unknown;
  readonly contentArgs: ReadonlySet<string> | 'all';
  readonly atMs: number;
  readonly zone: string;
}
