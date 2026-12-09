import { createHash } from 'node:crypto';
import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { withTriggersDropped } from '../database/with-triggers-dropped';
import { buildRenamedCondition } from '../migration/build-renamed-condition';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

const ruleHashColumns = [
  ['rules', 'rule_hash'],
  ['rule_revisions', 'rule_hash'],
  ['definition_rules', 'rule_hash'],
  ['seeded_rules', 'rule_hash'],
  ['runtime_rules', 'rule_hash'],
  ['runtime_rules', 'base_hash'],
  ['runtime_rules', 'definitions_hash'],
  ['snapshot_rules', 'rule_hash'],
  ['proposals', 'rule_hash'],
] as const;

// Snapshot hashes stay, because records and copies outside the database name a snapshot by hash.
// The migration cannot read a proposal's sealed rule body, so its readers treat one in the old
// names as erased.
export const ruleTaskNamesMigration: Migration = {
  name: 'store rules in the names tasks and task',
  up: async (tx) => {
    await withTriggersDropped(tx, async () => {
      const ruleHashes = await rewriteRuleVersions(tx);

      for (const [table, column] of ruleHashColumns) {
        await repointColumn(tx, table, column, ruleHashes);
      }

      const proposalHashes = await readProposalHashes(tx, ruleHashes);

      await removeOldRuleVersions(tx, ruleHashes);
      await repointColumn(tx, 'proposals', 'action_hash', proposalHashes);
      await repointColumn(tx, 'closed_rule_proposals', 'proposal_hash', proposalHashes);
      await repointColumn(tx, 'records', 'action_hash', proposalHashes);

      const movedHashes = new Map([...ruleHashes, ...proposalHashes]);

      await rewriteHashFields(tx, 'records', 'payload', movedHashes);
      await rewriteHashFields(tx, 'projection_changes', 'row', movedHashes);
      await rewriteSnapshotForms(tx);
    });
  },
};

const recordSchema = z.record(z.string(), z.unknown());

type HashMap = ReadonlyMap<string, string>;

async function rewriteRuleVersions(tx: Transaction<unknown>): Promise<HashMap> {
  const rows = await readQueryRows(
    sql`select rule_hash, rule from rule_versions
      where rule like ${'%"definitions"%'} or rule like ${'%definition%'}`,
    tx,
    z.object({ rule_hash: z.string(), rule: z.string() }),
  );

  const hashes = new Map<string, string>();

  for (const row of rows) {
    const form = buildTaskNamesForm(recordSchema.safeParse(JSON.parse(row.rule)).data);

    if (form === null) {
      continue;
    }

    const newHash = buildSHA256(toCanonicalJSON(form));

    // Two old rows can map to one new form, and the new form may already exist.
    await sql`insert into rule_versions (rule_hash, rule)
      values (${newHash}, ${JSON.stringify(form)}) on conflict do nothing`.execute(tx);

    hashes.set(row.rule_hash, newHash);
  }

  return hashes;
}

// The form the current parser and the rule store give the same rule, or null for a form with no
// old name. The key tasks takes the place of definitions, so the stored key order stays the order
// the rule store writes.
function buildTaskNamesForm(
  form: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> | null {
  if (form === undefined) {
    return null;
  }

  const cel = form['cel'];

  const renamedCel =
    typeof cel === 'string' ? buildRenamedCondition(cel, 'definition', 'task') : cel;

  if (!('definitions' in form) && renamedCel === cel) {
    return null;
  }

  return Object.fromEntries(
    Object.entries(form).map(([key, value]): [string, unknown] => {
      if (key === 'definitions') {
        return ['tasks', value];
      }

      return key === 'cel' ? [key, renamedCel] : [key, value];
    }),
  );
}

function buildSHA256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

// A frozen copy of the canonical JSON that the definitions module wrote when this migration was
// made.
function toCanonicalJSON(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => toCanonicalJSON(item)).join(',')}]`;
  }

  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .toSorted(([left], [right]) => (left < right ? -1 : 1))
      .map(([key, item]) => `${JSON.stringify(key)}:${toCanonicalJSON(item ?? null)}`);

    return `{${entries.join(',')}}`;
  }

  return JSON.stringify(value);
}

async function repointColumn(
  tx: Transaction<unknown>,
  table: string,
  column: string,
  hashes: HashMap,
): Promise<void> {
  for (const [oldHash, newHash] of hashes) {
    if (table === 'closed_rule_proposals') {
      await sql`insert or ignore into closed_rule_proposals (proposal_hash)
        select ${newHash} where exists (
          select 1 from closed_rule_proposals where proposal_hash = ${oldHash})`.execute(tx);

      await sql`delete from closed_rule_proposals where proposal_hash = ${oldHash}`.execute(tx);
    } else {
      await sql`update ${sql.table(table)} set ${sql.id(column)} = ${newHash}
        where ${sql.id(column)} = ${oldHash}`.execute(tx);
    }
  }
}

const changeSideSchema = z.object({ hash: z.string() }).nullable();

const changeSchema = z.object({
  ruleID: z.string(),
  before: changeSideSchema,
  after: changeSideSchema,
});

const effectChangeSchema = z.object({ tool: z.string(), remove: z.array(z.string()) });

const proposalPayloadSchema = z.object({
  proposalHash: z.string(),
  changes: z.array(changeSchema),
  effectChanges: z.array(effectChangeSchema).default([]),
});

// A rule proposal's hash covers the hashes of the rules it changes. A payload whose hash this
// recomputation does not reproduce is left as it is.
async function readProposalHashes(
  tx: Transaction<unknown>,
  ruleHashes: HashMap,
): Promise<Map<string, string>> {
  const rows = await readQueryRows(
    sql`select payload from records where kind = 'rules.change_proposed'`,
    tx,
    z.object({ payload: z.string() }),
  );

  const hashes = new Map<string, string>();

  for (const row of rows) {
    const payload = proposalPayloadSchema.safeParse(JSON.parse(row.payload));

    if (!payload.success) {
      continue;
    }

    const oldHash = buildProposalHash(payload.data, new Map());
    const newHash = buildProposalHash(payload.data, ruleHashes);

    if (oldHash === payload.data.proposalHash && newHash !== oldHash) {
      hashes.set(oldHash, newHash);
    }
  }

  return hashes;
}

type ProposalPayload = z.output<typeof proposalPayloadSchema>;

function buildProposalHash(proposal: ProposalPayload, moved: HashMap): string {
  const follow = (side: z.output<typeof changeSideSchema>) =>
    side === null ? null : (moved.get(side.hash) ?? side.hash);

  const rules = proposal.changes.map((change) => ({
    ruleID: change.ruleID,
    before: follow(change.before),
    after: follow(change.after),
  }));

  const effects = proposal.effectChanges.map((held) => ({ tool: held.tool, remove: held.remove }));
  const hashed = effects.length === 0 ? rules : { rules, effects };

  return buildSHA256(toCanonicalJSON(hashed));
}

async function removeOldRuleVersions(tx: Transaction<unknown>, hashes: HashMap): Promise<void> {
  for (const oldHash of hashes.keys()) {
    await sql`delete from rule_versions where rule_hash = ${oldHash}`.execute(tx);
  }
}

async function rewriteHashFields(
  tx: Transaction<unknown>,
  table: string,
  column: string,
  hashes: HashMap,
): Promise<void> {
  const rows = await readQueryRows(
    sql`select rowid as id, ${sql.id(column)} as text from ${sql.table(table)}
      where ${sql.id(column)} is not null`,
    tx,
    z.object({ id: z.number(), text: z.string() }),
  );

  for (const row of rows) {
    if (!(row.text.match(/[0-9a-f]{64}/gu) ?? []).some((found) => hashes.has(found))) {
      continue;
    }

    const parsed: unknown = JSON.parse(row.text);
    const moved = JSON.stringify(moveHashFields(parsed, hashes));

    // A hash that only a free-text field quotes moves nothing, so the stored text stays as it was.
    if (moved !== JSON.stringify(parsed)) {
      await sql`update ${sql.table(table)} set ${sql.id(column)} = ${moved}
        where rowid = ${row.id}`.execute(tx);
    }
  }
}

function moveHashFields(value: unknown, hashes: HashMap): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => moveHashFields(item, hashes));
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, moveHashField(key, item, hashes)]),
    );
  }

  return value;
}

// The keys that hold a rule or proposal hash in a record payload or a projection row. Only a value
// under one of these keys is rewritten, so a hash quoted in free text, such as a reason, stays.
const hashKeys = new Set([
  'ruleHash',
  'proposalHash',
  'actionHash',
  'hash',
  'rule_hash',
  'base_hash',
  'definitions_hash',
  'action_hash',
]);

// The keys that hold a list of rule hashes, such as the rules of a mandate.
const hashListKeys = new Set(['ruleHashes']);

function moveHashField(key: string, item: unknown, hashes: HashMap): unknown {
  if (hashKeys.has(key) && typeof item === 'string') {
    return hashes.get(item) ?? item;
  }

  if (hashListKeys.has(key) && Array.isArray(item)) {
    const entries: unknown[] = item;

    return entries.map((entry) =>
      typeof entry === 'string' ? (hashes.get(entry) ?? entry) : entry,
    );
  }

  return moveHashFields(item, hashes);
}

async function rewriteSnapshotForms(tx: Transaction<unknown>): Promise<void> {
  const rows = await readQueryRows(
    sql`select snapshot_hash, form from definition_snapshots
      where form like ${'%"definitions"%'} or form like ${'%definition%'}`,
    tx,
    z.object({ snapshot_hash: z.string(), form: z.string() }),
  );

  for (const row of rows) {
    const form = recordSchema.safeParse(JSON.parse(row.form));
    const policy = recordSchema.safeParse(form.data?.['policy']);
    const rules = z.array(recordSchema).safeParse(policy.data?.['rules']);

    if (!form.success || !policy.success || !rules.success) {
      continue;
    }

    const rewrittenRules = rules.data.map((entry) => {
      const stored = recordSchema.safeParse(entry['rule']);
      const nested = buildTaskNamesForm(stored.data);

      return nested === null ? (buildTaskNamesForm(entry) ?? entry) : { ...entry, rule: nested };
    });

    if (rewrittenRules.every((entry, index) => entry === rules.data[index])) {
      continue;
    }

    // A snapshot form is stored in canonical JSON.
    const text = toCanonicalJSON({
      ...form.data,
      policy: { ...policy.data, rules: rewrittenRules },
    });

    await sql`update definition_snapshots set form = ${text}
      where snapshot_hash = ${row.snapshot_hash}`.execute(tx);
  }
}
