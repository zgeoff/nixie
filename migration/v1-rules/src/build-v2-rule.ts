import { checkCondition } from '@heynixie/rules';
import { isRecord } from '@zgeoff/std';
import { ASKED_OPERATIONS } from './constants.ts';
import { collectV2Fields } from './fields/collect-v2-fields.ts';
import type { FieldsRead } from './fields/collect-v2-fields.ts';
import type { ActionScope, FieldsRole } from './fields/types.ts';
import type { ConversionContext } from './types.ts';

export type V2RuleRead =
  | {
      readonly kind: 'rule';
      readonly body: Readonly<Record<string, unknown>>;

      // the operations the rule names, or null for every operation
      readonly operations: readonly string[] | null;
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | { readonly kind: 'never'; readonly reason: string }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

// The v1 names a condition reads that v2's condition reads the same way. Every other v1 name means
// something else in v2, or nothing.

const MATCH_KEYS = new Set([
  'tools',
  'effects',
  'contexts',
  'tasks',
  'checks',
  'destinations',
  'sources',
  'vaultGroups',
  'cel',
]);

// An ask or a deny keeps every operation, and so does an except block of any rule.
const NOT_ASKED: ReadonlyMap<string, string> = new Map();

// One v1 rule as a v2 rule body for the assistant, the one actor v1's rules decided. An allow keeps
// only what v2 holds exactly or more narrowly, and never an operation nixie asks before; an ask or a
// deny keeps what v2 holds exactly or more broadly. An except block reads the other way to its rule.
export function buildV2Rule(
  v1ID: string,
  v1: Readonly<Record<string, unknown>>,
  context: ConversionContext,
): V2RuleRead {
  const ruling = v1['outcome'];
  const role: FieldsRole = ruling === 'allow' ? 'grant' : 'hold';
  const scope = pickScope(v1['contexts'], v1['tasks']);

  if (role === 'grant' && v1['lift'] !== undefined) {
    return { kind: 'never', reason: 'it holds a lift, which matched no call in v1 either' };
  }

  if (role === 'grant' && v1['mandate'] !== undefined) {
    return {
      kind: 'unrepresentable',
      reason:
        'it belongs to a mandate, which ends within a day, so the import leaves it out and the assistant can ask again',
    };
  }

  const blocks = collectExceptBlocks(v1, role, context);
  const asked = role === 'grant' ? collectAsked(blocks) : NOT_ASKED;
  const top = collectV2Fields(v1, { role, scope, context, asked });

  if (top.kind !== 'fields') {
    return top;
  }

  const condition = pickCondition(v1['cel'], role);

  if (condition.kind === 'unrepresentable') {
    return condition;
  }

  if (blocks.kind === 'unrepresentable') {
    return blocks;
  }

  const hadFields = Object.keys(v1).some((key) => MATCH_KEYS.has(key));
  const isConditionDropped = typeof v1['cel'] === 'string' && condition.cel === null;

  if (
    role === 'hold' &&
    hadFields &&
    (top.isBroadened || isConditionDropped) &&
    !top.isHeld &&
    condition.cel === null
  ) {
    return {
      kind: 'unrepresentable',
      reason:
        "v2 can't hold any part of its match, and holding every action of the assistant would stop far more than v1 did",
    };
  }

  // An allow that names no operation reaches every one, so a block takes out the asked ones.
  const excepted =
    top.operations === null
      ? [...asked].filter(([operation]) => context.effects.has(operation))
      : [];

  const except = [...blocks.blocks, ...excepted.map(([operation]) => ({ effects: [operation] }))];
  const expiresAtMs = typeof v1['expires'] === 'string' ? Date.parse(v1['expires']) : undefined;
  const note = typeof v1['note'] === 'string' ? v1['note'] : undefined;

  return {
    kind: 'rule',
    body: {
      name: v1ID,
      ruling,
      actors: [context.assistantID],
      ...top.fields,
      ...(condition.cel === null ? {} : { condition: condition.cel }),
      ...(except.length === 0 ? {} : { except }),
      ...(expiresAtMs === undefined ? {} : { expiresAtMs }),
      ...(note === undefined ? {} : { note }),
    },
    operations: top.operations,
    notes: [...top.notes, ...blocks.notes],
    attention: [
      ...top.attention,
      ...condition.attention,
      ...blocks.attention,
      ...excepted.map(([operation, reason]) => `left out ${operation}: ${reason}`),
    ],
  };
}

// A rule that names tasks meets only a task's action, whatever its contexts say.
function pickScope(contexts: unknown, tasks: unknown): ActionScope {
  if (Array.isArray(tasks)) {
    return 'task';
  }

  if (!Array.isArray(contexts) || contexts.length === 0) {
    return 'any';
  }

  if (contexts.every((name) => name === 'task')) {
    return 'task';
  }

  return contexts.includes('task') ? 'any' : 'conversation';
}

type BlocksRead =
  | {
      readonly kind: 'blocks';
      readonly blocks: readonly Readonly<Record<string, unknown>>[];
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

// An allow's block holds actions back, so a part let go only broadens the block and narrows the
// allow, and a block left with nothing would skip every action. An ask's or a deny's block lets
// actions through, so a block v2 can't hold exactly is left out, which only broadens the rule.
function collectExceptBlocks(
  v1: Readonly<Record<string, unknown>>,
  role: FieldsRole,
  context: ConversionContext,
): BlocksRead {
  const except: readonly unknown[] = Array.isArray(v1['except']) ? v1['except'] : [];
  const blockRole: FieldsRole = role === 'grant' ? 'hold' : 'grant';
  const blocks: Readonly<Record<string, unknown>>[] = [];
  const notes: string[] = [];
  const attention: string[] = [];

  for (const [index, block] of except.entries()) {
    const label = `the except block ${String(index + 1)}`;

    if (!isRecord(block)) {
      return { kind: 'unrepresentable', reason: `${label} can't be read` };
    }

    const blockScope = pickScope(
      block['contexts'] ?? v1['contexts'],
      block['tasks'] ?? v1['tasks'],
    );

    const read = collectV2Fields(block, {
      role: blockRole,
      scope: blockScope,
      context,
      asked: NOT_ASKED,
    });

    if (read.kind === 'never') {
      notes.push(`left out ${label}: ${read.reason}`);
    } else if (blockRole === 'hold') {
      const held = pickHeldBlock(read, label);

      if (held.kind === 'unrepresentable') {
        return held;
      }

      blocks.push(held.fields);
      attention.push(...held.attention);
    } else if (read.kind === 'unrepresentable') {
      attention.push(`left out ${label}, so the rule also holds those actions: ${read.reason}`);
    } else {
      blocks.push(read.fields);
      notes.push(...read.notes);
      attention.push(...read.attention);
    }
  }

  return { kind: 'blocks', blocks, notes, attention };
}

type HeldBlock =
  | {
      readonly kind: 'block';
      readonly fields: Readonly<Record<string, unknown>>;
      readonly attention: readonly string[];
    }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

function pickHeldBlock(
  read: FieldsRead | { readonly kind: 'unrepresentable'; readonly reason: string },
  label: string,
): HeldBlock {
  if (read.kind === 'unrepresentable' || !read.isHeld || Object.keys(read.fields).length === 0) {
    return {
      kind: 'unrepresentable',
      reason: `v2 can't hold ${label}, and the allow would let through what it held back`,
    };
  }

  return {
    kind: 'block',
    fields: read.fields,
    attention: read.attention,
  };
}

// The operations to leave out of an allow: each one nixie asks before, unless the allow's own block
// already holds every call of it, so the allow never let it through.
function collectAsked(read: BlocksRead): ReadonlyMap<string, string> {
  const excepted =
    read.kind === 'blocks' ? read.blocks.flatMap((block) => pickWholeEffects(block)) : [];

  return new Map([...ASKED_OPERATIONS].filter(([operation]) => !excepted.includes(operation)));
}

// The effects of a block that no other field narrows.
function pickWholeEffects(block: Readonly<Record<string, unknown>>): readonly unknown[] {
  const effects = block['effects'];

  return Array.isArray(effects) && Object.keys(block).length === 1 ? effects : [];
}

type ConditionRead =
  | {
      readonly kind: 'condition';
      readonly cel: string | null;
      readonly attention: readonly string[];
    }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

const SHARED_CONDITION_NAMES = new Set(['args', 'now']);

function pickCondition(cel: unknown, role: FieldsRole): ConditionRead {
  if (typeof cel !== 'string') {
    return { kind: 'condition', cel: null, attention: [] };
  }

  const read = collectConditionNames(cel);
  const foreign = read.filter((name) => !SHARED_CONDITION_NAMES.has(name));
  const isChecked = checkCondition({ cel, note: 'the import checks the condition' }).ok;

  if (foreign.length === 0 && isChecked) {
    return { kind: 'condition', cel, attention: [] };
  }

  const reason =
    foreign.length > 0
      ? `its condition reads ${foreign.join(', ')}, which v2 reads differently or not at all`
      : "its condition fails v2's check";

  return role === 'grant'
    ? { kind: 'unrepresentable', reason }
    : {
        kind: 'condition',
        cel: null,
        attention: [`left out its condition, so the rule holds more: ${reason}`],
      };
}

const V1_CONDITION_NAMES = ['tool', 'effects', 'context', 'task', 'destinations', 'sources'];

// The v1 names a condition reads, by name outside its quoted text.
function collectConditionNames(cel: string): readonly string[] {
  const bare = cel.replaceAll(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gu, '""');

  return V1_CONDITION_NAMES.filter((name) =>
    new RegExp(`(?<![.\\w])${name}(?!\\w)`, 'u').test(bare),
  );
}
