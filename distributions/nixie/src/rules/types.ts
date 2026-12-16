// What a tool does, in the words a rule names. These are v1's effect names, so a rules file written
// for v1 still reads the same here.
export const EFFECTS = [
  'read',
  'fetch',
  'memory_write',
  'write',
  'delete',
  'send',
  'spend',
  'sign_in',
  'account_origin',
  'account_create',
  'schedule',
  'code_run',
  'computer_run',
  'computer_take_back',
  'coding_start',
  'device',
  'install_package',
  'policy_widen',
  'policy_narrow',
  'budget_raise',
  'budget_lower',
  'export',
] as const;

export type Effect = (typeof EFFECTS)[number];

export type RuleOutcome = 'allow' | 'ask' | 'deny';

type Scalar = string | number | boolean;

export type RuleCheck =
  | { readonly arg: string; readonly op: 'eq'; readonly value: Scalar }
  | { readonly arg: string; readonly op: 'in'; readonly value: readonly Scalar[] }
  | { readonly arg: string; readonly op: 'matches'; readonly value: string };

// The fields that say which calls a rule matches. An except block holds only these.
export interface RuleMatchFields {
  readonly tools?: readonly string[];
  readonly effects?: readonly Effect[];
  readonly contexts?: readonly ('conversation' | 'task')[];
  readonly tasks?: readonly string[];
  readonly checks?: readonly RuleCheck[];
  readonly destinations?: readonly string[];
  readonly vaultGroups?: readonly string[];
}

export interface NixieRule extends RuleMatchFields {
  readonly id: string;
  readonly outcome: RuleOutcome;
  readonly except?: readonly RuleMatchFields[];
  readonly expiresAtMs?: number;

  // A CEL condition, which this release reads as one that errors on every call.
  readonly hasCondition: boolean;
  readonly note?: string;
}

// What a rule can name: each granted operation, what the assistant's call of it does (null for a host
// call no rule decides), and the arguments its tool takes (null when no tool declares them).
export type RuleCatalog = ReadonlyMap<
  string,
  {
    readonly effects: readonly Effect[] | null;
    readonly isAssistant: boolean;
    readonly arguments: ReadonlySet<string> | null;
  }
>;

// One call of the assistant as the rules read it. A call made outside any task is in the context
// conversation; task names the job the call runs for, or null.
export interface RuleCall {
  readonly operation: string;
  readonly effects: readonly Effect[];
  readonly context: 'conversation' | 'task';
  readonly task: string | null;
  readonly input: unknown;
  readonly nowMs: number;
}
