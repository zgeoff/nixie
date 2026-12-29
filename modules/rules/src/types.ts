import type { Listing, SubjectRef } from '@heynixie/kernel';
import type { z } from 'zod';
import type { matchFieldsSchema, ruleBodySchema } from './schema/rule-body-schema.ts';

export type RuleBody = z.output<typeof ruleBodySchema>;

export type MatchFields = z.output<typeof matchFieldsSchema>;

// The places a rule lists, or none for an action that reaches no place outside nixie.
export type PlaceReach = NonNullable<NonNullable<MatchFields['impact']>['destinations']>;

export type RuleCheck = NonNullable<MatchFields['checks']>[number];

export type RulingKind = RuleBody['ruling'];

export type NoteWriter = 'you' | 'nixie';

// The things that a rule's words call by name: by type, the name of each by the short ID that a rule
// holds.
export type UseNames = ReadonlyMap<string, ReadonlyMap<string, string>>;

// A rule as one change left it.
export interface WrittenRule {
  readonly item: SubjectRef;
  readonly shortID: string;
  readonly version: number;
}

// match: the rule applies; error: it might apply and can't be checked, so the action asks.
export type RuleMatch = 'match' | 'miss' | 'error';

// A rule whose fixed fields matched and whose condition failed.
export interface ConditionError {
  readonly rule: string;
  readonly ruling: RulingKind;

  // the condition library's code, or nixie's own, such as condition_too_costly
  readonly code: string;

  // the argument the condition reads and the call left out, when that is what failed
  readonly missing?: string;
}

// One rule in force, as the policy reads it.
export interface StoredRule {
  readonly item: SubjectRef;
  readonly shortID: string;
  readonly version: number;
  readonly atMs: number;

  // the log's place of the rule's last change of any kind, a restore included, for the latest-word check
  readonly changedSeq: number;
  readonly body: RuleBody | null;
}

// A rule as a list of the rules reads it, a retired one included.
export type ListedRule = StoredRule & {
  readonly state: 'active' | 'retired';

  // why the rule can't be read, or null
  readonly damage: string | null;
};

// A list that holds a place, such as @known, and the log's place of the event that put it there.
// sinceSeq is null when the list couldn't be read, so the place may be on it.
export interface HeldList {
  readonly name: string;
  readonly sinceSeq: number | null;
}

// A place an action reaches, with each list that holds it. A site that a request goes to over plain
// https, on the usual port and with no range, is of the kind host. Any other is of the kind origin.
export interface RuledPlace {
  readonly kind: string;
  readonly id: string;

  // the private range an origin's address must be in
  readonly within?: string;
  readonly lists?: readonly HeldList[];

  // the lists that hold the host of an origin
  readonly hostLists?: readonly HeldList[];
}

// A thing an action uses, by the short ID a rule names it with; null for one that has none yet,
// such as a skill not written yet, which only a rule that names its type alone can match.
export interface RuledUse {
  readonly type: string;
  readonly id: string | null;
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

    // where its requests go
    readonly contacts: readonly RuledPlace[] | 'any';
    readonly uses?: readonly RuledUse[];

    // in the distribution's one currency; null when it isn't known, left out when it costs nothing
    readonly price?: number | null;
  };
  readonly input: unknown;
  readonly contentArgs: ReadonlySet<string> | 'all';
  readonly atMs: number;

  // null when your zone can't be read
  readonly zone: string | null;
}

// What is installed for a rule to name.
export interface InstalledNames {
  readonly effects: ReadonlySet<string>;
  readonly placeLists: ReadonlySet<string>;
  readonly causeTypes: ReadonlySet<string>;
}

// How an operation has its arguments, as it is installed now, for the rule offered for it.
export interface OperationArguments {
  readonly contentArgs: readonly string[] | null;
  readonly pins: Readonly<Exclude<Listing['pins'], 'any'>>;
  readonly argumentNames: readonly string[];

  // whether the offered rule names the operation alone: a tool that another feature brought, such as a
  // connected server's, or an operation that declares it
  readonly isNamedAlone: boolean;
}
