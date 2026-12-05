import type {
  ConsentCheck,
  ContentSource,
  DecisionFault,
  DecisionLift,
  DecisionPlace,
  DestinationPermission,
  JSONObject,
} from '@heynixie/log/records';
import type { z } from 'zod';
import type { PlaceEntry } from './place/types';
import type { ruleBodySchema } from './rule/rule-body-schema';
import type { ruleSources } from './rule/rule-sources';
import type { effectNames } from './utils/effect-names';

export type Effect = (typeof effectNames)[number];

type RuleBody = z.output<typeof ruleBodySchema>;

export type Rule = Readonly<{ id: string } & RuleBody>;

export type RuleForm = Rule & JSONObject;

export type RuleOutcome = Rule['outcome'];

export type RuleCheck = NonNullable<Rule['checks']>[number];

export type RuleContext = string;

export type RuleSource = (typeof ruleSources)[number];

export interface RuleCall {
  readonly tool: string;
  readonly effects: readonly Effect[];
  readonly context: RuleContext;

  // the definition ID of the task run, or null
  readonly task: string | null;
  readonly args: Readonly<Record<string, unknown>>;

  // the top-level argument names that the tool declares as content, which a condition never reads
  readonly contentArgs: readonly string[];
  readonly destinations: readonly string[];
  readonly sources: readonly RuleSource[];

  // the short ID of the group of the entry that the call names; absent or null when it names none
  readonly entryGroup?: string | null;
  readonly at: number;
}

export type RuleChange = 'narrowing' | 'widening' | 'unchanged';

export interface EffectDeclaration {
  readonly effects: readonly Effect[];

  readonly destinations: readonly string[];

  readonly amount: string | null;

  readonly content: readonly string[];

  readonly results: Readonly<Record<string, ContentSource>>;

  // set on a call whose act lands where its destination says, so stages 7 and 8 never allow it
  // with no destination; part of the declaration that the snapshot hash covers
  readonly requiresDestination?: true;
}

export interface CallDestination {
  readonly value: string;

  // true only for the sender of a message that nixie read, or the organizer of an event it read
  readonly replyTarget: boolean;
}

// A change of a tool's effects: the tool's declaration in code stays the base.
export interface EffectOverride {
  readonly add: readonly Effect[];
  readonly remove: readonly Effect[];
}

export interface ConnectionScope {
  // The short IDs of the connections the caller's list allows the called tool; absent when the list
  // has no entry for the tool.
  readonly allowed?: readonly string[];

  // The connections that a call defining a job pins to a tool beyond what the caller's list allows
  // that tool.
  readonly widened?: readonly {
    readonly tool: string;
    readonly connections: readonly string[];
  }[];
}

export interface PolicyCall {
  readonly tool: string;
  readonly toolList: readonly string[];
  readonly context: RuleContext;
  readonly definitionID: string | null;

  // The version of the job's definition that the call's task run started on, whose destinations
  // give standing permission at stage 5; absent or null for a call with no job.
  readonly definitionHash?: string | null;

  // What the caller's tool list allows the call's connection; absent when it pins none.
  readonly connections?: ConnectionScope;
  readonly args: Readonly<Record<string, unknown>>;
  readonly destinations: readonly CallDestination[];
  readonly sources: readonly RuleSource[];

  // The short ID of the group of the entry that the call names, which a rule that lists groups matches.
  // Absent or null for a call on no entry.
  readonly entryGroup?: string | null;
  readonly at: number;

  // The call asks whatever an allow rule says, and no lift covers it, such as a call that needs its
  // owner's fresh tap. A deny still refuses it.
  readonly alwaysAsk?: boolean;

  // False when the tool's prepare step refuses every lift for the call, so a spend that a lift
  // covers asks instead. Absent leaves the lift as it is.
  readonly canLift?: boolean;

  // The only budget a lift may name for the call, such as the budget of the card a purchase pays
  // with. Absent lets a lift name any budget.
  readonly liftBudget?: string;

  // Joins the effects in force for the tool, for a call whose effects depend on what its input
  // names. A call without it takes the effects in force alone.
  readonly effects?: readonly Effect[];

  // the sequence of the owner_message that started this turn; null in a task run
  readonly turnMessageSequence: number | null;

  // sequences of owner messages that a task_message carried to this task
  readonly onBehalfOf: readonly number[];

  // the snapshot hash of the definitions the call runs under
  readonly snapshot: string;
}

// gate: no rule decided a memory write, so the memory gate decides it
export type PolicyOutcome = 'allow' | 'ask' | 'deny' | 'gate';

export type PolicyStage = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type AskCause =
  | 'outside_steering'
  | 'always_ask'
  | 'ask_rule'
  | 'no_rule'
  | 'condition_error';

// A rule whose condition errored on the call. `missing` names the argument a call left out, and
// never reaches the log.
export interface ConditionError {
  readonly ruleID: string;
  readonly outcome: RuleOutcome;
  readonly revision: number;
  readonly code: string;
  readonly missing?: string;
}

export interface DecisionDetail {
  readonly outcome: PolicyOutcome;
  readonly stage: PolicyStage;
  readonly rule: {
    readonly id: string;
    readonly revision: number;
    readonly others: readonly string[];
  } | null;
  readonly cause?: AskCause;
  readonly defect?: 'direct_request' | 'repeat';
  readonly destinations: readonly {
    readonly value: string;
    readonly permission: DestinationPermission | null;
  }[];

  // a deny: the first blocked place in destination order; an allow at stage 7: every place that
  // allowed it; unset when no place decided
  readonly places?: readonly DecisionPlace[];
  readonly consent?: ConsentCheck;
  readonly snapshot: string;
  readonly fault?: DecisionFault;

  // every rule whose condition errored on this call, whatever its outcome
  readonly conditionErrors?: readonly ConditionError[];

  // set when an allow rule's lift let a purchase past stage 4
  readonly lift?: DecisionLift;
}

// An allow rule that matched the call, with the checks the memory gate reads to see what it covers.
export interface AllowingRule {
  readonly id: string;
  readonly revision: number;
  readonly checks: readonly RuleCheck[];
}

// What a call to a tool that declares memory_write carries to the tool, beside the stored decision.
export interface MemoryWriteFacts {
  // every allow rule that matched the call, by ID; the first is the rule the decision names
  readonly allowing: readonly AllowingRule[];

  // set for a tool whose held call is an action proposal, so an ask rule holds it there and not as
  // a memory proposal
  readonly holdsAsAction?: true;
}

// An allow rule that matched the call and lists the call's tool by its exact name.
export interface NamingRule {
  readonly id: string;
  readonly revision: number;
}

export interface PolicyDecision {
  readonly decision: DecisionDetail;
  readonly sentence: string | null;

  // present only on an ask: the effects the decision judged, which the snapshot's declaration and
  // the call's own added effects set
  readonly effects?: readonly Effect[];

  // present only on an allow by a rule, when a matched allow rule lists the tool by its exact name
  readonly namingRules?: readonly NamingRule[];

  // present only when the declaration the decision used holds memory_write
  readonly memoryWrite?: MemoryWriteFacts;
}

export interface RuleEntry {
  readonly id: string;
  readonly revision: number;
  readonly rule: Rule;
}

// An entry of the directory as a call reads it: the name serves the consent check's typed-name match.
export interface PolicyPlace extends PlaceEntry {
  readonly name: string | null;
}

// What the decision point reads from the snapshot a call runs under, never from the latest one.
export interface PolicyInputs {
  readonly rules: readonly RuleEntry[];
  readonly places: readonly PolicyPlace[];
  readonly tools: ReadonlyMap<string, EffectDeclaration>;
}

export interface ConsentMessage {
  readonly sequence: number;
  readonly text: string;
  readonly spans: readonly {
    readonly start: number;
    readonly end: number;
    readonly source: 'typed' | 'pasted' | 'dropped' | 'dictated' | 'unknown';
  }[];
  readonly sentAt: number;
}

export interface ConsentAnswer {
  readonly verdict: 'asserted' | 'not_asserted' | 'unsure';
  readonly failure: 'timeout' | 'error' | 'unreadable' | null;
}

interface ConsentCheckRequest {
  readonly prompt: string;
  readonly input: string;
}

export type RunConsentCheck = (request: ConsentCheckRequest) => Promise<ConsentAnswer>;

// The stage a decision point is running, which a fault wrapper reads when the point throws or stalls.
export interface StageProgress {
  stage: PolicyStage;
}

export type DecisionPoint = (call: PolicyCall, progress?: StageProgress) => Promise<PolicyDecision>;
