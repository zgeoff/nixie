import type { Refusal } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { Excluded, V1RuleChangeRow, V1RuleRow, V1RuleSource } from './types';

// What the import needs to know of this release's operations to read a v1 rule.
export interface RuleNames {
  // Every operation of the assistant a rule can name.
  readonly operations: ReadonlySet<string>;

  // The operations a task's call can be.
  readonly taskOperations: ReadonlySet<string>;

  // Whether a rule's tool pattern names an operation, as nixie start reads it.
  readonly isToolMatch: (pattern: string, operation: string) => boolean;

  // v1's tools that this release names another way, or doesn't have.
  readonly v1ToolNames: Readonly<
    Record<
      string,
      | { readonly kind: 'renamed'; readonly operation: string }
      | { readonly kind: 'gone'; readonly fix: string }
    >
  >;
}

export interface CarriedRule {
  readonly id: string;

  // The rule's fields as a rules file holds them, without its ID.
  readonly body: Readonly<Record<string, unknown>>;

  // Where the rule comes from and what the import changed, in words for the owner.
  readonly notes: readonly string[];

  // What the owner should check before putting the rule in force.
  readonly attention: readonly string[];
}

export interface LeftOutRule {
  readonly id: string;
  readonly reason: string;
}

export interface RulePlan {
  readonly carried: readonly CarriedRule[];
  readonly leftOut: readonly LeftOutRule[];
  readonly refusals: readonly Refusal[];
  readonly excluded: readonly Excluded[];
}

// Reads each v1 rule in force as this release would, naming each v1 task by the job it became. A
// part that matches no call here is left out; one that let a call run is told to the owner. A rule
// whose authority or text the import can't account for refuses the import.
export function collectRulePlan(
  source: V1RuleSource,
  jobIDs: ReadonlyMap<string, string>,
  names: RuleNames,
): RulePlan {
  const carried: CarriedRule[] = [];
  const leftOut: LeftOutRule[] = [];
  const refusals: Refusal[] = [];

  for (const rule of source.rules) {
    if (rule.rule_hash === null) {
      continue;
    }

    const picked = pickRule({ source, jobIDs, names }, rule, rule.rule_hash);

    if (picked.kind === 'refused') {
      refusals.push(picked.refusal);
    } else if (picked.kind === 'left-out') {
      leftOut.push({ id: rule.rule_id, reason: picked.reason });
    } else {
      carried.push(picked.rule);
    }
  }

  return {
    carried,
    leftOut,
    refusals,
    excluded: collectRuleExcluded(source, carried.length, leftOut.length),
  };
}

type RulePick =
  | { readonly kind: 'carried'; readonly rule: CarriedRule }
  | { readonly kind: 'left-out'; readonly reason: string }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

interface RuleReading {
  readonly source: V1RuleSource;
  readonly jobIDs: ReadonlyMap<string, string>;
  readonly names: RuleNames;
}

function pickRule(reading: RuleReading, rule: V1RuleRow, ruleHash: string): RulePick {
  const id = rule.rule_id;
  const version = reading.source.versions.find((row) => row.rule_hash === ruleHash);
  const parsed = version === undefined ? null : parseJson(version.rule);
  const outcome = isRecord(parsed) ? parsed['outcome'] : undefined;

  if (!isRecord(parsed) || (outcome !== 'allow' && outcome !== 'ask' && outcome !== 'deny')) {
    return refuseRule(
      'rule-unreadable',
      `v1's rule ${id} is in force, and its text is missing or can't be read. Restore nixie.db and keys.db from a backup v1 took, and import again.`,
    );
  }

  const change = reading.source.changes.find(
    (row) => row.rule_id === id && row.state === 'in_force' && row.rule_hash === ruleHash,
  );

  if (change === undefined && rule.origin !== 'definitions') {
    return refuseRule(
      'rule-change-missing',
      `v1's rule ${id} is in force with no change in force that made it, so the import can't tell who allowed it. Restore nixie.db and keys.db from a backup v1 took, and import again.`,
    );
  }

  if (change !== undefined && change.changed_by !== 'owner' && outcome === 'allow') {
    return refuseRule(
      'rule-authority-unknown',
      `v1's allow rule ${id} was put in force by ${change.changed_by}, not by the owner, and v2 lets only the owner allow a call. Approve the rule again in v1, or retire it there, stop v1, and import again.`,
    );
  }

  const read = buildV2Rule(parsed, outcome === 'allow', reading.jobIDs, reading.names);

  if (read.kind === 'never') {
    return { kind: 'left-out', reason: read.reasons.join('; ') };
  }

  return {
    kind: 'carried',
    rule: {
      id,
      body: read.body,
      notes: [renderOrigin(reading.source, rule, change), ...read.notes],
      attention: read.attention,
    },
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function refuseRule(code: string, detail: string): RulePick {
  return { kind: 'refused', refusal: { code, detail } };
}

type RuleRead =
  | {
      readonly kind: 'rule';
      readonly body: Readonly<Record<string, unknown>>;
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | { readonly kind: 'never'; readonly reasons: readonly string[] };

const V2_TASK_SEND = 'tasks.send';

const TASK_SEND_KEPT_OUT =
  "this rule doesn't allow a task's tasks.send, which v1 had no tool for and which can also reach the main thread; v1's task.message reached only tasks";

function buildV2Rule(
  parsed: Readonly<Record<string, unknown>>,
  isAllow: boolean,
  jobIDs: ReadonlyMap<string, string>,
  names: RuleNames,
): RuleRead {
  const { id: _id, except, ...fields } = parsed;
  const contexts = fields['contexts'];
  const tasks = fields['tasks'];

  const top = buildV2Fields(
    fields,
    { isGrant: isAllow, scope: pickScope(contexts, tasks) },
    jobIDs,
    names,
  );

  if (top.kind === 'never') {
    return top;
  }

  const notes = [...top.notes];
  const attention = [...top.attention];
  const blocks: unknown[] = [];

  if (isAllow && top.isTaskSendReached) {
    blocks.push({ tools: [V2_TASK_SEND], contexts: ['task'] });
    attention.push(TASK_SEND_KEPT_OUT);
  }

  const exceptions: readonly unknown[] = Array.isArray(except) ? except : [];

  for (const [index, block] of exceptions.entries()) {
    if (!isRecord(block)) {
      blocks.push(block);
      continue;
    }

    const read = buildV2Fields(
      block,
      {
        isGrant: !isAllow,
        scope: pickScope(block['contexts'] ?? contexts, block['tasks'] ?? tasks),
      },
      jobIDs,
      names,
    );

    if (read.kind === 'fields' && !isAllow && read.isTaskSendReached && top.isTaskSendReached) {
      attention.push(
        `the except block ${String(index + 1)} is left out, so the rule also holds those calls: it would let a job's tasks.send skip this rule, and tasks.send can also reach the main thread`,
      );
    } else if (read.kind === 'fields') {
      blocks.push(read.fields);
      notes.push(...read.notes);
      attention.push(...read.attention);
    } else if (!isAllow) {
      attention.push(
        `the except block ${String(index + 1)} is left out, so the rule also holds those calls: ${read.reasons.join('; ')}`,
      );
    }
  }

  if (isAllow && fields['destinations'] !== undefined) {
    attention.push(
      "v2 doesn't check destinations, so this rule allows its calls whatever they name",
    );
  }

  return {
    kind: 'rule',
    body: { ...top.fields, ...(blocks.length > 0 ? { except: blocks } : {}) },
    notes,
    attention,
  };
}

// Which calls the fields can meet: only a task's, a task's or the conversation's, or only the
// conversation's.
type CallScope = 'task' | 'any' | 'conversation';

interface FieldsRead {
  // Whether these fields let a call run: an allow rule's, or an ask or deny rule's except block.
  readonly isGrant: boolean;
  readonly scope: CallScope;
}

type FieldsResult =
  | {
      readonly kind: 'fields';
      readonly fields: Readonly<Record<string, unknown>>;
      readonly notes: readonly string[];
      readonly attention: readonly string[];

      // Whether the fields can match a task's call of tasks.send.
      readonly isTaskSendReached: boolean;
    }
  | { readonly kind: 'never'; readonly reasons: readonly string[] };

type ToolPick =
  | { readonly kind: 'keep'; readonly names: readonly unknown[]; readonly leftOut?: string }
  | { readonly kind: 'drop'; readonly reason: string };

// A list that keeps none of its values matches no call, and so neither do the fields that hold it.
function buildV2Fields(
  fields: Readonly<Record<string, unknown>>,
  read: FieldsRead,
  jobIDs: ReadonlyMap<string, string>,
  names: RuleNames,
): FieldsResult {
  const result: Record<string, unknown> = { ...fields };
  const notes: string[] = [];
  const dropped: string[] = [];
  const tools = fields['tools'];
  const tasks = fields['tasks'];

  if (Array.isArray(tools)) {
    const kept: unknown[] = [];

    for (const tool of tools) {
      const picked: ToolPick =
        typeof tool === 'string' ? pickTool(tool, read, names) : { kind: 'keep', names: [tool] };

      if (picked.kind === 'keep') {
        kept.push(...picked.names);

        if (picked.leftOut !== undefined) {
          dropped.push(`${String(tool)}: ${picked.leftOut}`);
        }
      } else {
        dropped.push(`${String(tool)}: ${picked.reason}`);
      }
    }

    if (kept.length === 0) {
      return { kind: 'never', reasons: dropped };
    }

    result['tools'] = [...new Set(kept)];
  }

  if (Array.isArray(tasks)) {
    const kept: unknown[] = [];

    for (const task of tasks) {
      const jobID = typeof task === 'string' ? jobIDs.get(task) : undefined;

      if (jobID === undefined) {
        dropped.push(`${String(task)}: no v2 job was imported from this v1 task`);
      } else {
        kept.push(jobID);
        notes.push(`tasks names the job imported from v1's task ${String(task)}`);
      }
    }

    if (kept.length === 0) {
      return { kind: 'never', reasons: dropped };
    }

    result['tasks'] = kept;
  }

  const keptTools = result['tools'];

  return {
    kind: 'fields',
    fields: result,
    notes,
    attention: read.isGrant ? dropped.map((reason) => `left out ${reason}`) : [],
    isTaskSendReached:
      read.scope !== 'conversation' &&
      (!Array.isArray(keptTools) ||
        keptTools.some(
          (tool) => typeof tool === 'string' && names.isToolMatch(tool, V2_TASK_SEND),
        )),
  };
}

const V1_TASK_MESSAGE = 'task.message';

const TASK_SEND_WIDENS =
  "a v2 task messages with tasks.send, which can also reach the main thread, and a rule can't keep it to tasks";

// v1's task.message from a task is v2's tasks.send, which can also reach the main thread and which
// no rule can keep to tasks; from the conversation it is v2's tasks.message. A grant keeps only the
// part that allows no more than v1 did, and a hold keeps both.
function pickTool(name: string, read: FieldsRead, names: RuleNames): ToolPick {
  if (name.includes('*')) {
    return { kind: 'keep', names: [name] };
  }

  if (name === V1_TASK_MESSAGE && read.scope !== 'conversation') {
    return pickTaskMessage(read);
  }

  if (name === V2_TASK_SEND && read.isGrant && read.scope !== 'conversation') {
    return { kind: 'drop', reason: TASK_SEND_WIDENS };
  }

  const old = names.operations.has(name) ? undefined : names.v1ToolNames[name];

  if (old?.kind === 'gone') {
    return { kind: 'drop', reason: old.fix };
  }

  const operation = old?.operation ?? name;

  if (!names.operations.has(operation)) {
    return { kind: 'drop', reason: 'v2 has no such operation' };
  }

  if (read.scope === 'task' && !names.taskOperations.has(operation)) {
    return { kind: 'drop', reason: `a v2 task never calls ${operation}` };
  }

  return { kind: 'keep', names: [operation] };
}

function pickTaskMessage(read: FieldsRead): ToolPick {
  if (read.scope === 'task') {
    return read.isGrant
      ? { kind: 'drop', reason: TASK_SEND_WIDENS }
      : { kind: 'keep', names: [V2_TASK_SEND] };
  }

  return read.isGrant
    ? {
        kind: 'keep',
        names: ['tasks.message'],
        leftOut: `its use from a task: ${TASK_SEND_WIDENS}`,
      }
    : { kind: 'keep', names: ['tasks.message', V2_TASK_SEND] };
}

// A rule that names tasks matches only a task's call, whatever its contexts say.
function pickScope(contexts: unknown, tasks: unknown): CallScope {
  if (Array.isArray(tasks)) {
    return 'task';
  }

  if (!Array.isArray(contexts) || contexts.length === 0) {
    return 'any';
  }

  if (contexts.every((context) => context === 'task')) {
    return 'task';
  }

  return contexts.includes('task') ? 'any' : 'conversation';
}

function renderOrigin(
  source: V1RuleSource,
  rule: V1RuleRow,
  change: V1RuleChangeRow | undefined,
): string {
  if (change === undefined) {
    const path = source.folderRules.find((row) => row.rule_id === rule.rule_id)?.path;

    return path === undefined
      ? "from v1's definitions folder"
      : `from v1's definitions folder, in ${path}`;
  }

  const by =
    change.changed_by === 'owner'
      ? 'approved by the owner'
      : `put in force by ${change.changed_by}`;

  const on = new Date(change.changed_at).toISOString().slice(0, 10);

  return `${by} in v1 on ${on}, in the change ${change.change_id}: ${change.reason}`;
}

function collectRuleExcluded(
  source: V1RuleSource,
  carriedCount: number,
  leftOutCount: number,
): Excluded[] {
  const removed = source.rules.filter((rule) => rule.rule_hash === null).length;

  return [
    {
      table: 'rules',
      rows: carriedCount,
      reason: 'an in-force rule the candidate rules file carries',
    },
    {
      table: 'rules',
      rows: leftOutCount,
      reason: 'an in-force rule the candidate leaves out, for the reason the outcome gives',
    },
    {
      table: 'rules',
      rows: removed,
      reason: 'a removed rule; its records stay in imported history',
    },
    {
      table: 'runtime_rules',
      rows: source.changes.length,
      reason:
        "a rule change; its records stay in imported history, and the candidate names each carried rule's change",
    },
    {
      table: 'rule_versions',
      rows: source.versions.length,
      reason: 'a rule version; the candidate carries each version in force',
    },
    {
      table: 'definition_rules',
      rows: source.folderRules.length,
      reason: "the definitions folder's index of its rules; the candidate names each rule's file",
    },
    {
      table: 'rule_revisions',
      rows: source.historyRows.rule_revisions,
      reason: 'a rule revision; its records stay in imported history',
    },
    {
      table: 'snapshot_rules',
      rows: source.historyRows.snapshot_rules,
      reason: "a v1 definitions snapshot's rule set; v2 reads rules only from NIXIE_RULES_DIR",
    },
    {
      table: 'seeded_rules',
      rows: source.historyRows.seeded_rules,
      reason: 'the rules a v1 seed put in force; the candidate carries the rules in force now',
    },
    {
      table: 'rule_fires',
      rows: source.historyRows.rule_fires,
      reason: 'when a rule last decided a call; v2 keeps no such time',
    },
  ].filter((entry) => entry.rows > 0);
}
