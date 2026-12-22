import { isRecord } from '@zgeoff/std';
import type { ConversionContext } from '../types.ts';
import { V1_TOOL_NAMES } from '../v1-tools/v1-tool-names.ts';
import type { V1ToolNames } from '../v1-tools/v1-tool-names.ts';
import { collectHeldToo } from './collect-held-too.ts';
import { collectJobs } from './collect-jobs.ts';
import { collectV2Checks } from './collect-v2-checks.ts';
import { isGlobMatch } from './is-glob-match.ts';
import { pickConditionalHold } from './pick-conditional-hold.ts';
import { pickDestinations } from './pick-destinations.ts';
import type { ActionScope, FieldsReading, FieldsRole } from './types.ts';

export interface FieldsRead {
  readonly kind: 'fields';

  // v2 match fields, which the rules schema parses once the rule is whole
  readonly fields: Readonly<Record<string, unknown>>;

  // the operations the fields name, or null when they name none and so reach every operation
  readonly operations: readonly string[] | null;

  // true when tools, jobs, checks or places still narrow the fields
  readonly isHeld: boolean;

  // true when a hold let a part of v1's match go, and so holds more than v1 did
  readonly isBroadened: boolean;
  readonly notes: readonly string[];
  readonly attention: readonly string[];
}

export type FieldsResult =
  | FieldsRead
  | { readonly kind: 'never'; readonly reason: string }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

const JOB_TYPE = 'tasks.job';
const RUN_TYPE = 'tasks.run';

const MATCH_FIELD_NAMES = [
  'tools',
  'effects',
  'contexts',
  'tasks',
  'checks',
  'destinations',
  'sources',
  'vaultGroups',
] as const;

const NOT_PORTED = 'which v2 has not ported yet';

// Reads the match fields one v1 rule or except block holds as v2 match fields. A grant part v2
// can't hold makes the whole grant unrepresentable, unless leaving it out only narrows; a hold part
// v2 can't hold is let go, which only broadens. An operation in `asked` is left out.
export function collectV2Fields(
  v1: Readonly<Record<string, unknown>>,
  reading: FieldsReading,
): FieldsResult {
  const role = reading.role;
  const context = reading.context;

  const malformed = MATCH_FIELD_NAMES.filter(
    (name) => v1[name] !== undefined && !Array.isArray(v1[name]),
  );

  if (role === 'grant' && malformed.length > 0) {
    return {
      kind: 'unrepresentable',
      reason: `it holds ${malformed.join(', ')} in a shape v1's rules never read as a list`,
    };
  }

  const notes: string[] = [];
  const attention: string[] = [];
  const fields: Record<string, unknown> = {};

  const v1Effects = Array.isArray(v1['effects'])
    ? v1['effects'].filter((effect) => typeof effect === 'string')
    : null;

  const named = Array.isArray(v1['tools']) ? v1['tools'] : null;

  const tools =
    named ?? (v1Effects === null ? null : collectToolsOfEffects(v1Effects, role, context));

  let isHeld = false;
  let isBroadened = false;
  let operations: readonly string[] | null = null;
  let isRenamed = false;

  if (named === null && v1Effects !== null) {
    attention.push("v1's coarse effects become the v1 tools that declared them");
  }

  if (tools !== null) {
    const effectsOnly = named === null ? v1Effects : null;
    const read = collectTools(tools, v1Effects, effectsOnly, reading);

    if (read.kind !== 'tools') {
      return read;
    }

    fields['effects'] = [...read.effects];
    operations = read.operations;
    isRenamed = read.notes.length > 0;
    isHeld = true;
    isBroadened = read.isBroadened;

    notes.push(...read.notes);
    attention.push(...read.attention);
  }

  const contexts = pickContexts(v1['contexts'], reading);

  if (contexts.kind !== 'contexts') {
    return contexts;
  }

  if (contexts.cause !== null) {
    fields['cause'] = [...contexts.cause];
  }

  isBroadened ||= contexts.isBroadened;

  attention.push(...contexts.attention);

  if (Array.isArray(v1['tasks'])) {
    const jobs = collectJobs(v1['tasks'], role, context);

    if (jobs.kind === 'never') {
      return jobs;
    }

    if (jobs.kind === 'every-job') {
      fields['cause'] = [RUN_TYPE];
      isBroadened = true;
    } else {
      fields['subjects'] = jobs.subjects.map((id) => ({ type: JOB_TYPE, id }));
      isHeld = true;
    }

    notes.push(...jobs.notes);
    attention.push(...jobs.attention);
  }

  if (Array.isArray(v1['checks'])) {
    const checks = v1['checks'].filter((check) => isRecord(check));

    if (role === 'grant' && checks.length < v1['checks'].length) {
      return { kind: 'unrepresentable', reason: "it holds a check v1's rules can't read" };
    }

    const read = collectV2Checks(checks, role, operations, context);

    if (read.kind === 'unrepresentable') {
      return read;
    }

    if (read.checks.length > 0) {
      fields['checks'] = read.checks;
      isHeld = true;
    }

    isBroadened ||= read.isBroadened;

    attention.push(...read.attention);

    if (read.checks.length > 0 && (role === 'hold' || isRenamed)) {
      attention.push('check that each argument the checks read still has that name in v2');
    }
  }

  for (const name of ['destinations', 'sources', 'vaultGroups'] as const) {
    if (v1[name] === undefined) {
      continue;
    }

    const kept = name === 'destinations' ? pickDestinations(v1[name], role) : null;

    if (kept !== null) {
      fields['impact'] = { destinations: 'none' };
      isHeld = true;

      attention.push(
        "v1's @task places become no place outside nixie, so the rule allows less than v1 did",
      );
    } else if (role === 'grant') {
      return { kind: 'unrepresentable', reason: `it reads ${name}, ${NOT_PORTED}` };
    } else {
      isBroadened = true;

      attention.push(`v2 has not ported ${name} yet, so the rule now holds them all`);
    }
  }

  return { kind: 'fields', fields, operations, isHeld, isBroadened, notes, attention };
}

// The v1 tools whose own effects a v1 effects list meets: for a grant, every effect of the tool is
// listed, as v1 read an allow; for a hold, any one is.
function collectToolsOfEffects(
  listed: readonly string[],
  role: FieldsRole,
  context: ConversionContext,
): readonly string[] {
  return [...context.v1ToolEffects]
    .filter(([, effects]) => isEffectsMet(effects, listed, role))
    .map(([tool]) => tool);
}

function isEffectsMet(
  declared: readonly string[],
  listed: readonly string[],
  role: FieldsRole,
): boolean {
  return role === 'grant'
    ? declared.length > 0 && declared.every((effect) => listed.includes(effect))
    : declared.some((effect) => listed.includes(effect));
}

type ToolsResult =
  | {
      readonly kind: 'tools';
      readonly effects: readonly string[];
      readonly operations: readonly string[];
      readonly isBroadened: boolean;
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | { readonly kind: 'never'; readonly reason: string }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

// A grant keeps a tool only when v1's coarse effects let it through; a hold keeps every tool.
function collectTools(
  tools: readonly unknown[],
  v1Effects: readonly string[] | null,
  effectsOnly: readonly string[] | null,
  reading: FieldsReading,
): ToolsResult {
  let isBroadened = false;
  const operations: string[] = [];
  const dropped: string[] = [];

  const left = new Set<string>();

  const attention: string[] = [];
  const notes: string[] = [];

  for (const tool of tools) {
    if (typeof tool !== 'string') {
      dropped.push(`${String(tool)}: it is not a tool name`);
      continue;
    }

    const declared =
      v1Effects === null ? null : reading.context.v1ToolEffects.get(tool.split('/')[0] ?? tool);

    if (v1Effects !== null && declared === undefined && reading.role === 'grant') {
      return {
        kind: 'unrepresentable',
        reason: [
          `it names v1's coarse effects, and the import doesn't know which ${tool} declared`,
          ...describeAsked(tools, reading).map((line) => `nor would it keep ${line}`),
        ].join('; '),
      };
    }

    if (v1Effects !== null && declared === undefined) {
      isBroadened = true;
    } else if (
      v1Effects !== null &&
      declared !== undefined &&
      declared !== null &&
      !isEffectsMet(declared, v1Effects, reading.role)
    ) {
      dropped.push(`${tool}: v1's effects on this rule never meet it`);
      continue;
    }

    const picked = pickTool(tool, reading);

    if (picked.kind === 'unrepresentable') {
      return picked;
    }

    if (picked.kind === 'drop') {
      dropped.push(`${tool}: ${picked.reason}`);
      continue;
    }

    const kept = picked.operations.filter((operation) => !reading.asked.has(operation));

    for (const operation of picked.operations) {
      if (reading.asked.has(operation)) {
        left.add(operation);
      }
    }

    if (kept.length === 0) {
      continue;
    }

    const partial = reading.context.v1PartialEffects.get(tool.split('/')[0] ?? tool) ?? [];
    const conditional = pickConditionalHold(declared, v1Effects, partial, reading.role);

    if (conditional !== null) {
      isBroadened = true;

      attention.push(
        `v1 held ${tool} on ${conditional.join(', ')} only on some calls or on none, so the rule holds more than v1 did: every ${kept.join(' and ')}`,
      );
    }

    operations.push(...kept);
    attention.push(...picked.attention);

    isBroadened ||= picked.isBroadened;

    if (kept.some((operation) => operation !== tool)) {
      notes.push(`${tool} is ${kept.join(' and ')} in v2`);
    }
  }

  const asked = describeAsked([...left], reading);

  if (reading.role === 'grant') {
    attention.push(...[...asked, ...dropped].map((reason) => `left out ${reason}`));
  } else {
    const heldToo = collectHeldToo(operations, effectsOnly, reading.context.effects);

    operations.push(...heldToo.operations);
    attention.push(...heldToo.attention);
  }

  if (operations.length === 0 && asked.length > 0) {
    return {
      kind: 'unrepresentable',
      reason: `it allows nothing more in v2: ${[...asked, ...dropped].join('; ')}`,
    };
  }

  if (operations.length === 0) {
    const reason = dropped.length === 0 ? 'no v1 tool declared its effects' : dropped.join('; ');

    return { kind: 'never', reason: `it names no v2 operation: ${reason}` };
  }

  const kept = [...new Set(operations)];
  const effects = [...new Set(kept.flatMap((operation) => pickEffects(operation, reading)))];
  const widened = collectWidened(kept, effects, reading);

  if (reading.role === 'grant' && widened.length > 0) {
    return {
      kind: 'unrepresentable',
      reason: `its effects would also allow ${widened.join(', ')}, which it doesn't name`,
    };
  }

  return { kind: 'tools', effects, operations: kept, isBroadened, notes, attention };
}

// Each named operation that nixie asks before, with the reason.
function describeAsked(names: readonly unknown[], reading: FieldsReading): readonly string[] {
  return [...reading.asked]
    .filter(([operation]) => names.includes(operation))
    .map(([operation, reason]) => `${operation}: ${reason}`);
}

type ToolPick =
  | {
      readonly kind: 'keep';
      readonly operations: readonly string[];
      readonly isBroadened: boolean;
      readonly attention: readonly string[];
    }
  | { readonly kind: 'drop'; readonly reason: string }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

const V2_TASK_SEND = 'tasks.send';
const V1_TASK_MESSAGE = 'task.message';

const TASK_SEND_WIDENS =
  "a v2 task messages with tasks.send, which can also reach the main thread, and a rule can't keep it to tasks";

function pickTool(name: string, reading: FieldsReading): ToolPick {
  const [base = name, variant] = name.split('/');

  if (variant !== undefined) {
    return reading.role === 'grant'
      ? { kind: 'drop', reason: 'v2 has no tool variants' }
      : pickVariantBase(base, reading);
  }

  if (name.includes('*')) {
    return pickPattern(name, reading);
  }

  if (name === V1_TASK_MESSAGE && reading.scope !== 'conversation') {
    return pickTaskMessage(reading);
  }

  if (name === V2_TASK_SEND && reading.role === 'grant' && reading.scope !== 'conversation') {
    return { kind: 'drop', reason: TASK_SEND_WIDENS };
  }

  const isInstalled = reading.context.effects.has(name);
  const old = isInstalled ? undefined : V1_TOOL_NAMES[name];

  if (old?.kind === 'gone') {
    return pickGoneTool(name, old, reading);
  }

  const operation = old?.operation ?? name;

  if (!reading.context.effects.has(operation)) {
    return { kind: 'drop', reason: 'v2 has no such operation' };
  }

  return { kind: 'keep', operations: [operation], isBroadened: false, attention: [] };
}

function pickVariantBase(base: string, reading: FieldsReading): ToolPick {
  const picked = pickTool(base, reading);

  return picked.kind === 'keep'
    ? {
        ...picked,
        isBroadened: true,
        attention: [`v2 has no tool variants, so the rule holds every ${base}`],
      }
    : picked;
}

// A pattern keeps its v1 meaning only where v1's names are v2's: a grant whose pattern covers a
// renamed tool can't be held, and a hold adds each renamed tool's v2 name.
function pickPattern(pattern: string, reading: FieldsReading): ToolPick {
  const renamed = Object.entries(V1_TOOL_NAMES).filter(([name]) => isGlobMatch(pattern, name));

  if (reading.role === 'grant' && renamed.length > 0) {
    return {
      kind: 'unrepresentable',
      reason: `its pattern ${pattern} covers v1 tools that v2 renamed or doesn't have`,
    };
  }

  const installed = [...reading.context.effects.keys()];
  const matched = installed.filter((operation) => isGlobMatch(pattern, operation));
  const targets = renamed.flatMap(([, entry]) => pickPatternTarget(entry, reading.role));

  const operations = [...new Set([...matched, ...targets])].filter((operation) =>
    reading.context.effects.has(operation),
  );

  if (operations.length === 0) {
    return { kind: 'drop', reason: `no v2 operation fits ${pattern}` };
  }

  return {
    kind: 'keep',
    operations,
    isBroadened: false,
    attention:
      reading.role === 'grant'
        ? [
            `${pattern} now covers ${operations.filter((operation) => !reading.asked.has(operation)).join(', ')}; check that v1 had each`,
          ]
        : [],
  };
}

// A hold also reaches the operation v2 does a gone tool's work with; a grant never does.
function pickPatternTarget(entry: V1ToolNames[string], role: FieldsRole): readonly string[] {
  if (entry.kind === 'renamed') {
    return [entry.operation];
  }

  return role === 'hold' && entry.successor !== undefined ? [entry.successor] : [];
}

const V2_TASK_MESSAGE = 'tasks.message';

// Only installed operations: an effect no feature has matches no action, so naming it keeps nothing.
function pickTaskMessage(reading: FieldsReading): ToolPick {
  const isInstalled = (operation: string) => reading.context.effects.has(operation);

  if (reading.role === 'hold') {
    const operations = [V2_TASK_MESSAGE, V2_TASK_SEND].filter((operation) =>
      isInstalled(operation),
    );

    return operations.length === 0
      ? { kind: 'drop', reason: 'v2 has no such operation' }
      : { kind: 'keep', operations, isBroadened: false, attention: [] };
  }

  if (reading.scope === 'task') {
    return { kind: 'drop', reason: TASK_SEND_WIDENS };
  }

  if (!isInstalled(V2_TASK_MESSAGE)) {
    return { kind: 'drop', reason: 'v2 has no such operation' };
  }

  return {
    kind: 'keep',
    operations: [V2_TASK_MESSAGE],
    isBroadened: false,
    attention: [`left out its use from a task: ${TASK_SEND_WIDENS}`],
  };
}

type GoneTool = Extract<V1ToolNames[string], { readonly kind: 'gone' }>;

// v2 does some gone tools' work with another operation: a hold moves to it, which holds at least
// what v1 held, and a grant leaves the tool out.
function pickGoneTool(name: string, gone: GoneTool, reading: FieldsReading): ToolPick {
  const successor = gone.successor;

  if (
    reading.role === 'grant' ||
    successor === undefined ||
    !reading.context.effects.has(successor)
  ) {
    return { kind: 'drop', reason: gone.fix };
  }

  return {
    kind: 'keep',
    operations: [successor],
    isBroadened: true,
    attention: [`v2 does what ${name} did with ${successor}, so the rule holds every ${successor}`],
  };
}

function pickEffects(operation: string, reading: FieldsReading): readonly string[] {
  const declared = reading.context.effects.get(operation) ?? [];

  return declared.length === 0 ? [operation] : declared;
}

// The installed operations, other than the named ones, whose every effect the list holds: an allow
// on the list would cover them too.
function collectWidened(
  named: readonly string[],
  effects: readonly string[],
  reading: FieldsReading,
): readonly string[] {
  return [...reading.context.effects.keys()].filter(
    (operation) =>
      !named.includes(operation) &&
      pickEffects(operation, reading).every((effect) => effects.includes(effect)),
  );
}

type ContextsResult =
  | {
      readonly kind: 'contexts';
      readonly cause: readonly string[] | null;
      readonly isBroadened: boolean;
      readonly attention: readonly string[];
    }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

// A task's context is a job run's cause. The conversation's alone needs an except block, which
// the rule builder adds from the scope.
function pickContexts(contexts: unknown, reading: FieldsReading): ContextsResult {
  if (!Array.isArray(contexts)) {
    return { kind: 'contexts', cause: null, isBroadened: false, attention: [] };
  }

  const others = contexts.filter((name) => name !== 'task' && name !== 'conversation').map(String);

  if (reading.role === 'grant') {
    return pickGrantContexts(others, reading.scope);
  }

  if (reading.scope === 'any' && others.length === 0) {
    return { kind: 'contexts', cause: null, isBroadened: false, attention: [] };
  }

  const what =
    others.length > 0
      ? `the context ${others.join(', ')}`
      : "a task's actions from the conversation's";

  return {
    kind: 'contexts',
    cause: null,
    isBroadened: true,
    attention: [`v2 can't yet tell ${what} apart, so the rule holds its actions in every context`],
  };
}

// A grant to a task's actions becomes one to a job run's: every run carries tasks.run, and a task
// the owner started may not, so the grant only narrows. The conversation alone would need every
// task's action to carry tasks.run.
function pickGrantContexts(others: readonly string[], scope: ActionScope): ContextsResult {
  if (others.length > 0) {
    return {
      kind: 'unrepresentable',
      reason: `it names the context ${others.join(', ')}, ${NOT_PORTED}`,
    };
  }

  if (scope === 'conversation') {
    return {
      kind: 'unrepresentable',
      reason:
        "it allows only the conversation's actions, and v2 can't yet tell those from every task's",
    };
  }

  return {
    kind: 'contexts',
    cause: scope === 'task' ? [RUN_TYPE] : null,
    isBroadened: false,
    attention: [],
  };
}
