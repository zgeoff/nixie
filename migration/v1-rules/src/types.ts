import type { ChangeInput } from '@heynixie/rules';

// The v1 rows the converter reads, from the stopped source's private copy.

// A rule as v1 holds it now. A null hash is a removed rule.
export interface V1RuleRow {
  readonly rule_id: string;
  readonly rule_hash: string | null;

  // definitions (from the definitions folder) or nixie (a change made at runtime).
  readonly origin: string;
}

// A runtime change of a rule, and who made it.
export interface V1RuleChangeRow {
  readonly change_id: string;
  readonly rule_id: string;
  readonly rule_hash: string | null;

  // in_force, adopted, superseded or retired.
  readonly state: string;

  // owner or nixie.
  readonly changed_by: string;
  readonly reason: string;
  readonly changed_at: number;
}

interface V1RuleVersionRow {
  readonly rule_hash: string;

  // The rule as JSON text, in the rules file's fields, with its ID.
  readonly rule: string;
}

// A rule the definitions folder holds, by the path of its file.
interface V1FolderRuleRow {
  readonly rule_id: string;
  readonly path: string;
}

export type RuleHistoryTable =
  | 'rule_revisions'
  | 'snapshot_rules'
  | 'seeded_rules'
  | 'rule_fires'
  | 'closed_rule_proposals'
  | 'suggested_rule_answers'
  | 'suggested_rule_checks'
  | 'suggested_rule_groups';

export interface V1RuleSource {
  readonly rules: readonly V1RuleRow[];
  readonly changes: readonly V1RuleChangeRow[];
  readonly versions: readonly V1RuleVersionRow[];
  readonly folderRules: readonly V1FolderRuleRow[];

  // The effects each v1 tool held in the definitions snapshot in force, by the tool's v1 name, with
  // the definitions folder's effect overrides applied. Empty when v1 seeded no definitions.
  readonly toolEffects: ReadonlyMap<string, readonly string[]>;

  // Rows of the tables the import reads only to account for, by table.
  readonly historyRows: Readonly<Record<RuleHistoryTable, number>>;
}

// A reason the whole import stops, in the shape the import's extension contract gives it.
export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface ConversionContext {
  // the v2 task imported from each v1 task, by the task's definition ID
  readonly taskIDs: ReadonlyMap<string, string>;

  // every installed operation with the effects it declares, as the host reports them
  readonly effects: ReadonlyMap<string, readonly string[]>;

  // the coarse effects each v1 tool declared, such as send, by the tool's v1 name
  readonly v1ToolEffects: ReadonlyMap<string, readonly string[]>;

  // every installed operation with the argument paths its input takes, such as image.eventID
  readonly arguments: ReadonlyMap<string, ReadonlySet<string>>;

  // the effects of those that v1 declared on only some calls of a tool, or that the definitions
  // folder took off it, by the tool's v1 name
  readonly v1PartialEffects: ReadonlyMap<string, readonly string[]>;

  // the actor the import made for v1's assistant: v1's rules decided its calls, and the host's export
  readonly assistantID: string;

  // the actor of the commands typed on nixie's own machine
  readonly hostID: string;
  readonly nowMs: number;
}

export interface ConvertedRule {
  readonly v1RuleID: string;
  readonly input: ChangeInput;

  // the write that holds the rest of the v1 rule for the host's export of the log, when it takes a
  // rule of its own
  readonly exportInput?: ChangeInput;

  // where the rule comes from and what the converter changed, for the manifest
  readonly notes: readonly string[];

  // what you should check, such as a part of a deny that now catches more
  readonly attention: readonly string[];
}

// A rule the import leaves out, with the reason: one v2 can't hold as exactly or more strictly than
// v1 did, and one that matches no v2 action
export interface LeftOutRule {
  readonly v1RuleID: string;
  readonly reason: string;
}

export interface Excluded {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface V1RuleConversion {
  // denies, then asks, then allows, each by v1 rule ID: act them in this order
  readonly changes: readonly ConvertedRule[];
  readonly unrepresentable: readonly LeftOutRule[];
  readonly matchesNothing: readonly LeftOutRule[];
  readonly refusals: readonly Refusal[];
  readonly excluded: readonly Excluded[];
}
