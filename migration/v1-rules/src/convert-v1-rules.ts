import { ruleBodySchema, ruleChangeSchema } from '@heynixie/rules';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { buildExportDeny } from './build-export-deny.ts';
import { buildV2Rule } from './build-v2-rule.ts';
import type { V2RuleRead } from './build-v2-rule.ts';
import { collectV1RuleExcluded } from './collect-v1-rule-excluded.ts';
import { LOG_EXPORT, PLACE_BLOCK_RULE_IDS } from './constants.ts';
import type {
  ConversionContext,
  ConvertedRule,
  LeftOutRule,
  Refusal,
  V1RuleChangeRow,
  V1RuleConversion,
  V1RuleRow,
  V1RuleSource,
} from './types.ts';

const RULING_ORDER = ['deny', 'ask', 'allow'] as const;

type RuleRead =
  | {
      readonly kind: 'rule';

      // the assistant's rule, then the host's for the export of the log, or either alone
      readonly bodies: readonly Readonly<Record<string, unknown>>[];
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | Exclude<V2RuleRead, { kind: 'rule' }>;

// Converts each v1 rule in force to rules.change writes, for the assistant and the host's log export,
// denies first, then asks, then allows; v1 and v2 both take the strictest match in any order. An ask
// or a deny v2 can't hold refuses the import, since the starter rules would allow what it stopped.
export function convertV1Rules(source: V1RuleSource, context: ConversionContext): V1RuleConversion {
  const read: { readonly id: string; readonly ruling: string; readonly result: RuleRead }[] = [];
  const refusals: Refusal[] = [];
  const unrepresentable: LeftOutRule[] = [];
  const matchesNothing: LeftOutRule[] = [];
  let expired = 0;

  for (const row of source.rules) {
    if (row.rule_hash === null || PLACE_BLOCK_RULE_IDS.has(row.rule_id)) {
      continue;
    }

    const picked = pickV1Rule(source, row, row.rule_hash);

    if (picked.kind === 'refused') {
      refusals.push(picked.refusal);
      continue;
    }

    const expiresAtMs =
      typeof picked.rule['expires'] === 'string' ? Date.parse(picked.rule['expires']) : null;

    if (expiresAtMs !== null && expiresAtMs <= context.nowMs) {
      expired += 1;
      continue;
    }

    const result = buildRuleRead(row.rule_id, picked.rule, context);

    read.push({ id: row.rule_id, ruling: String(picked.rule['outcome']), result });

    if (result.kind === 'never') {
      matchesNothing.push({ v1RuleID: row.rule_id, reason: result.reason });
    } else if (result.kind === 'unrepresentable' && picked.rule['outcome'] === 'allow') {
      unrepresentable.push({ v1RuleID: row.rule_id, reason: result.reason });
    } else if (result.kind === 'unrepresentable') {
      refusals.push({
        code: 'rule-unconvertible',
        detail: `v1's ${String(picked.rule['outcome'])} rule ${row.rule_id} can't be held in v2: ${result.reason}. Leaving it out would let the starter rules allow what it stopped. Change it in v1 so it names tools, tasks or checks, or retire it, then stop v1 and import again.`,
      });
    }
  }

  const changes: ConvertedRule[] = [];

  for (const ruling of RULING_ORDER) {
    for (const rule of read
      .filter((entry) => entry.ruling === ruling)
      .toSorted((left, right) => (left.id < right.id ? -1 : 1))) {
      if (rule.result.kind !== 'rule') {
        continue;
      }

      const unknownAuthority = isAuthorityKnown(source, rule.id)
        ? []
        : ['v1 recorded no authority for this rule'];

      const bodies = rule.result.bodies.map((body) =>
        unknownAuthority.length === 0
          ? body
          : { ...body, note: renderUnknownAuthorityNote(body['note']) },
      );

      const parsed = z
        .tuple([ruleChangeSchema], ruleChangeSchema)
        .safeParse(bodies.map((body) => ({ kind: 'write', body })));

      if (!parsed.success) {
        const issue = parsed.error.issues
          .map((entry) => `${entry.path.slice(1).join('.')}: ${entry.message}`)
          .join('; ');

        const reason = `v2's rules refuse it as converted: ${issue}`;

        if (ruling === 'allow') {
          unrepresentable.push({ v1RuleID: rule.id, reason });
        } else {
          refusals.push({
            code: 'rule-unconvertible',
            detail: `v1's ${ruling} rule ${rule.id} converts to a rule v2 refuses (${issue}), and leaving it out would let more through. Retire it in v1, or change it, stop v1, and import again.`,
          });
        }

        continue;
      }

      const [input, exportInput] = parsed.data;

      changes.push({
        v1RuleID: rule.id,
        input,
        ...(exportInput === undefined ? {} : { exportInput }),
        notes: [renderOrigin(source, rule.id), ...rule.result.notes],
        attention: [...unknownAuthority, ...rule.result.attention],
      });
    }
  }

  return {
    changes,
    unrepresentable,
    matchesNothing,
    refusals,
    excluded: collectV1RuleExcluded(source, expired),
  };
}

type V1RulePick =
  | { readonly kind: 'rule'; readonly rule: Readonly<Record<string, unknown>> }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

function pickV1Rule(source: V1RuleSource, row: V1RuleRow, ruleHash: string): V1RulePick {
  const id = row.rule_id;
  const version = source.versions.find((entry) => entry.rule_hash === ruleHash);
  const parsed = version === undefined ? null : parseJSON(version.rule);
  const outcome = isRecord(parsed) ? parsed['outcome'] : undefined;

  if (!isRecord(parsed) || (outcome !== 'allow' && outcome !== 'ask' && outcome !== 'deny')) {
    return refuseRule(
      'rule-unreadable',
      `v1's rule ${id} is in force, and its text is missing or can't be read. Restore nixie.db and keys.db from a backup v1 took, and import again.`,
    );
  }

  const change = findInForceChange(source, row, ruleHash);

  if (change === undefined && row.origin !== 'definitions') {
    return refuseRule(
      'rule-change-missing',
      `v1's rule ${id} is in force with no change in force that made it, so the import can't tell who allowed it. Restore nixie.db and keys.db from a backup v1 took, and import again.`,
    );
  }

  return { kind: 'rule', rule: parsed };
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function refuseRule(code: string, detail: string): V1RulePick {
  return { kind: 'refused', refusal: { code, detail } };
}

function findInForceChange(
  source: V1RuleSource,
  row: V1RuleRow,
  ruleHash: string,
): V1RuleChangeRow | undefined {
  return source.changes.find(
    (entry) =>
      entry.rule_id === row.rule_id && entry.state === 'in_force' && entry.rule_hash === ruleHash,
  );
}

// One v1 rule as what it holds for the assistant and for the host's export of the log. The assistant
// can't reach the export, so its part never names it.
function buildRuleRead(
  id: string,
  v1: Readonly<Record<string, unknown>>,
  context: ConversionContext,
): RuleRead {
  const built = buildV2Rule(id, v1, {
    ...context,
    effects: new Map([...context.effects].filter(([operation]) => operation !== LOG_EXPORT)),
    arguments: new Map([...context.arguments].filter(([operation]) => operation !== LOG_EXPORT)),
  });

  if (built.kind === 'unrepresentable') {
    return built;
  }

  const suffix = ' (log export)';
  const nameLimit = ruleBodySchema.shape.name.maxLength ?? id.length + suffix.length;

  const exportName =
    built.kind === 'rule' ? `${id.slice(0, nameLimit - suffix.length)}${suffix}` : id;

  const exportDeny = buildExportDeny(exportName, v1, context);

  if (built.kind === 'never') {
    return exportDeny === null
      ? built
      : {
          kind: 'rule',
          bodies: [exportDeny.body],
          notes: exportDeny.notes,
          attention: exportDeny.attention,
        };
  }

  return {
    kind: 'rule',
    bodies: exportDeny === null ? [built.body] : [built.body, exportDeny.body],
    notes: [...built.notes, ...(exportDeny?.notes ?? [])],
    attention: [...new Set([...built.attention, ...(exportDeny?.attention ?? [])])],
  };
}

// An ask or a deny with no operations of its own reaches every allow.
// A rule from v1's definitions folder, or one the owner put in force. v1 recorded no authority for
// any other.
function isAuthorityKnown(source: V1RuleSource, id: string): boolean {
  const row = source.rules.find((entry) => entry.rule_id === id);

  const change =
    row === undefined || row.rule_hash === null
      ? undefined
      : findInForceChange(source, row, row.rule_hash);

  return change === undefined || change.changed_by === 'owner';
}

const UNKNOWN_AUTHORITY_NOTE =
  'Imported from v1, which recorded no authority for this rule; nobody approved it in this install.';

// The rule's own note keeps the v1 origin, so its history never reads as an approval.
function renderUnknownAuthorityNote(note: unknown): string {
  return typeof note === 'string' && note !== ''
    ? `${note} ${UNKNOWN_AUTHORITY_NOTE}`
    : UNKNOWN_AUTHORITY_NOTE;
}

function renderOrigin(source: V1RuleSource, id: string): string {
  const row = source.rules.find((entry) => entry.rule_id === id);

  const change =
    row === undefined || row.rule_hash === null
      ? undefined
      : findInForceChange(source, row, row.rule_hash);

  if (change === undefined) {
    const path = source.folderRules.find((entry) => entry.rule_id === id)?.path;

    return path === undefined
      ? "from v1's definitions folder"
      : `from v1's definitions folder, in ${path}`;
  }

  const on = new Date(change.changed_at).toISOString().slice(0, 10);

  return change.changed_by === 'owner'
    ? `approved by the owner in v1 on ${on}, in the change ${change.change_id}`
    : `in force in v1 since ${on}, in the change ${change.change_id}, with no authority recorded`;
}
