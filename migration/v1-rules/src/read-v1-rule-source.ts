import type { V1Source } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { RuleHistoryTable, V1RuleSource } from './types.ts';

// Reads every v1 rule row the conversion reads or accounts for. The source checks pin the v1
// schema, whose strict tables hold these types, so a value of another type is a damaged source.
export function readV1RuleSource(source: V1Source): V1RuleSource {
  return {
    rules: source
      .all('SELECT rule_id, rule_hash, origin FROM rules ORDER BY rule_id')
      .map((row) => ({
        rule_id: readText(row, 'rule_id'),
        rule_hash: readOptionalText(row, 'rule_hash'),
        origin: readText(row, 'origin'),
      })),
    changes: source
      .all(
        `SELECT change_id, rule_id, rule_hash, state, changed_by, reason, changed_at
        FROM runtime_rules ORDER BY changed_at, change_id`,
      )
      .map((row) => ({
        change_id: readText(row, 'change_id'),
        rule_id: readText(row, 'rule_id'),
        rule_hash: readOptionalText(row, 'rule_hash'),
        state: readText(row, 'state'),
        changed_by: readText(row, 'changed_by'),
        reason: readText(row, 'reason'),
        changed_at: readInteger(row, 'changed_at'),
      })),
    versions: source.all('SELECT rule_hash, rule FROM rule_versions').map((row) => ({
      rule_hash: readText(row, 'rule_hash'),
      rule: readText(row, 'rule'),
    })),
    folderRules: source.all('SELECT rule_id, path FROM definition_rules').map((row) => ({
      rule_id: readText(row, 'rule_id'),
      path: readText(row, 'path'),
    })),
    toolEffects: readSnapshotToolEffects(source),
    historyRows: {
      rule_revisions: readRowCount(source, 'rule_revisions'),
      snapshot_rules: readRowCount(source, 'snapshot_rules'),
      seeded_rules: readRowCount(source, 'seeded_rules'),
      rule_fires: readRowCount(source, 'rule_fires'),
      closed_rule_proposals: readRowCount(source, 'closed_rule_proposals'),
      suggested_rule_answers: readRowCount(source, 'suggested_rule_answers'),
      suggested_rule_checks: readRowCount(source, 'suggested_rule_checks'),
      suggested_rule_groups: readRowCount(source, 'suggested_rule_groups'),
    },
  };
}

function readText(row: unknown, column: string): string {
  const value = readValue(row, column);

  if (typeof value !== 'string') {
    throw new TypeError(`the v1 column ${column} holds ${typeof value}, not text`);
  }

  return value;
}

function readValue(row: unknown, column: string): unknown {
  if (typeof row !== 'object' || row === null || !(column in row)) {
    throw new TypeError(`a v1 row lacks the column ${column}`);
  }

  return Object.entries(row).find(([key]) => key === column)?.[1];
}

function readOptionalText(row: unknown, column: string): string | null {
  return readValue(row, column) === null ? null : readText(row, column);
}

function readInteger(row: unknown, column: string): number {
  const value = readValue(row, column);
  const number = typeof value === 'bigint' ? Number(value) : value;

  if (typeof number !== 'number' || !Number.isSafeInteger(number)) {
    throw new TypeError(`the v1 column ${column} holds ${typeof value}, not a whole number`);
  }

  return number;
}

// v1 decided each call by the effects its snapshot held, which carry the folder's overrides. A
// source with no definitions tables never seeded any.
function readSnapshotToolEffects(source: V1Source): ReadonlyMap<string, readonly string[]> {
  const tables = source
    .all(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('definition_seeds', 'definition_snapshots')",
    )
    .map((row) => readText(row, 'name'));

  if (tables.length < 2) {
    return new Map();
  }

  const row = source.get(
    `SELECT snapshot.form FROM definition_seeds AS seed
      JOIN definition_snapshots AS snapshot ON snapshot.snapshot_hash = seed.snapshot_hash
      ORDER BY seed.seed DESC LIMIT 1`,
  );

  if (row === undefined || row === null) {
    return new Map();
  }

  const form: unknown = JSON.parse(readText(row, 'form'));
  const policy = isRecord(form) ? form['policy'] : undefined;
  const tools = isRecord(policy) ? policy['tools'] : undefined;

  if (!Array.isArray(tools)) {
    throw new TypeError("the v1 snapshot in force holds no list of its tools' effects");
  }

  return new Map(tools.map((tool) => readToolEffects(tool)));
}

function readToolEffects(tool: unknown): [string, readonly string[]] {
  const effects = isRecord(tool) ? tool['effects'] : undefined;

  if (
    !isRecord(tool) ||
    typeof tool['name'] !== 'string' ||
    !Array.isArray(effects) ||
    !effects.every((effect) => typeof effect === 'string')
  ) {
    throw new TypeError(
      "the v1 snapshot in force holds a tool's effects in a shape v1 never wrote",
    );
  }

  return [tool['name'], effects.filter((effect) => typeof effect === 'string')];
}

function readRowCount(source: V1Source, table: RuleHistoryTable): number {
  return readInteger(source.get(`SELECT count(*) AS count FROM ${table}`), 'count');
}
