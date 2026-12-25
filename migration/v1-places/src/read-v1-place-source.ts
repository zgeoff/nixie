import type { V1Source } from '@heynixie/v1-import/extension';
import { isOneOf, isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { V1_BLOCK_RULE_IDS } from './constants.ts';
import type {
  V1BlockRule,
  V1BlockRuleChange,
  V1PlaceRecord,
  V1PlaceRow,
  V1PlaceSource,
} from './types.ts';

const tableRow = z.object({ name: z.string() });
const countRow = z.object({ count: z.int() });

// Reads v1's directory, the records behind it with their sealed parts opened, and the two rules that
// list blocked places. A v1 from before the directory has none of its tables, and reads as empty.
export async function readV1PlaceSource(source: V1Source): Promise<V1PlaceSource> {
  const tables = new Set(
    source
      .all("SELECT name FROM sqlite_master WHERE type = 'table'")
      .map((row) => tableRow.parse(row).name),
  );

  const hasPlaces = tables.has('places');

  return {
    rows: hasPlaces ? readRows(source) : [],
    removalCount: hasPlaces
      ? countRow.parse(source.get('SELECT count(*) AS count FROM place_removals')).count
      : 0,
    records: hasPlaces ? await readRecords(source) : [],

    // With a directory and no rules table, the read throws, because the blocks would be lost.
    blockRules: hasPlaces || tables.has('rules') ? readBlockRules(source) : [],
    blockRuleChanges: readBlockRuleChanges(source),
    headAtMs: source.head.recordedAtMs,
  };
}

const placeRow = z.object({
  place_id: z.string().min(1),
  short_id: z.string().min(1),
  origin: z.enum(['added', 'contact']),
  kind: z.enum(['site', 'mail_domain', 'address', 'phone', 'handle', 'contact']),
  trust: z.enum(['blocked', 'known', 'read', 'act', 'self']),
  added_by: z.enum(['you', 'proposal', 'card', 'seed', 'nixie_own']),
  name: z.string().nullable(),
  domain: z.string().nullable(),
  subdomains: z.int().nullable(),
  added_sequence: z.int(),
  name_sequence: z.int().nullable(),
  is_removed: z.int(),
});

function readRows(source: V1Source): readonly V1PlaceRow[] {
  return source
    .all(
      `SELECT places.place_id, short_id, origin, kind, trust, added_by, name, domain, subdomains,
          added_sequence, name_sequence,
          (places.removed_sequence IS NOT NULL OR place_removals.place_id IS NOT NULL) AS is_removed
        FROM places LEFT JOIN place_removals ON place_removals.place_id = places.place_id
        ORDER BY added_sequence, places.place_id`,
    )
    .map((value) => {
      const row = placeRow.parse(value);

      return {
        placeID: row.place_id,
        shortID: row.short_id,
        origin: row.origin,
        kind: row.kind,
        trust: row.trust,
        addedBy: row.added_by,
        name: row.name,
        domain: row.domain,
        hasSubdomains: row.subdomains === 1,
        addedSequence: row.added_sequence,
        nameSequence: row.name_sequence,
        isRemoved: row.is_removed === 1,
      };
    });
}

const recordRow = z.object({
  sequence: z.int(),
  recorded_at: z.int(),
  payload: z.string(),
  key_id: z.string().nullable(),
  sealed: z.instanceof(Uint8Array).nullable(),
});

async function readRecords(source: V1Source): Promise<readonly V1PlaceRecord[]> {
  const rows = source
    .all(
      `SELECT sequence, recorded_at, payload, key_id, sealed FROM records
        WHERE kind IN ('places.added', 'places.changed', 'places.removed', 'places.acted',
          'policy.contact_marked_known', 'policy.contact_unmarked')
        ORDER BY sequence`,
    )
    .map((row) => recordRow.parse(row));

  const records: V1PlaceRecord[] = [];

  for (const row of rows) {
    const fields = await readFields(source, row.key_id, row.sealed);

    const payload = parseRecord(row.payload) ?? {};

    records.push({
      sequence: row.sequence,
      atMs: row.recorded_at,

      // The removal of an address names its place only in the sealed part.
      placeID:
        pickText(payload, 'placeID') ??
        pickText(payload, 'contactID') ??
        pickText(fields, 'placeID'),
      payload,
      fields,
    });
  }

  return records;
}

// v1 seals a record's fields under the record's own key, bound to the key's ID.
async function readFields(
  source: V1Source,
  keyID: string | null,
  sealed: Uint8Array | null,
): Promise<V1PlaceRecord['fields']> {
  if (keyID === null || sealed === null) {
    return null;
  }

  const opened = await source.openSealed(keyID, sealed, keyID);

  return opened.kind === 'open' ? parseRecord(new TextDecoder().decode(opened.bytes)) : null;
}

function parseRecord(text: string): V1PlaceRecord['fields'] {
  try {
    const parsed: unknown = JSON.parse(text);

    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function pickText(fields: V1PlaceRecord['fields'], name: string): string | null {
  const value = fields?.[name];

  return typeof value === 'string' ? value : null;
}

const ruleRow = z.object({
  rule_id: z.string(),
  rule: z.string().nullable(),
  changed_at: z.int().nullable(),
});

function readBlockRules(source: V1Source): readonly V1BlockRule[] {
  return source
    .all(
      `SELECT rules.rule_id, rule_versions.rule,
          (SELECT max(changed_at) FROM runtime_rules
            WHERE runtime_rules.rule_id = rules.rule_id
              AND runtime_rules.rule_hash = rules.rule_hash
              AND runtime_rules.state = 'in_force') AS changed_at
        FROM rules LEFT JOIN rule_versions ON rule_versions.rule_hash = rules.rule_hash
        WHERE rules.rule_id IN ('place-blocked', 'place-blocked-personal')
          AND rules.rule_hash IS NOT NULL
        ORDER BY rules.rule_id`,
    )
    .map((value) => {
      const row = ruleRow.parse(value);

      return { ruleID: row.rule_id, rule: row.rule, changedAtMs: row.changed_at };
    });
}

const changeRow = z.object({ sequence: z.int(), payload: z.string() });
const anyRuleChange = z.object({ ruleID: z.string() });

const blockRuleChange = z.object({
  changeID: z.string(),
  ruleID: z.string(),
  ruleHash: z.string().nullable(),
  sentence: z.string().nullable(),
  changedBy: z.enum(['owner', 'nixie']),
  reason: z.string(),
});

// Every change to a block rule that v1 ever recorded, without the list that each one holds.
function readBlockRuleChanges(source: V1Source): readonly V1BlockRuleChange[] {
  return source
    .all(
      `SELECT sequence, payload FROM records
        WHERE kind = 'rules.runtime_changed'
        ORDER BY sequence`,
    )
    .map((value) => {
      const row = changeRow.parse(value);

      return { sequence: row.sequence, payload: parseRecord(row.payload) };
    })
    .filter((row) => isOneOf(anyRuleChange.parse(row.payload).ruleID, V1_BLOCK_RULE_IDS))
    .map((row) => {
      const change = blockRuleChange.parse(row.payload);

      return {
        sequence: row.sequence,
        changeID: change.changeID,
        ruleID: change.ruleID,
        changedBy: change.changedBy,
        reason: change.reason,
        hasRule: change.ruleHash !== null || change.sentence !== null,
      };
    });
}
