import { createHash } from 'node:crypto';
import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { withTriggersDropped } from '../database/with-triggers-dropped';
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

// Each stored form that names a tool moves to the new name, and each hash that covers a rule
// follows. A stored task definition keeps its names, which its readers map. The oldest reader rises
// to this migration, because the release before it cannot match the new names.
export const toolNamesMigration: Migration = {
  name: 'store tool names in one style',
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
      await rewriteActionTools(tx);
      await rewriteRecordTools(tx);
      await rewriteBudgets(tx);
    });
  },
};

const recordSchema = z.record(z.string(), z.unknown());

type HashMap = ReadonlyMap<string, string>;

async function rewriteRuleVersions(tx: Transaction<unknown>): Promise<HashMap> {
  const rows = await readQueryRows(
    sql`select rule_hash, rule from rule_versions where rule like ${'%"tools"%'}`,
    tx,
    z.object({ rule_hash: z.string(), rule: z.string() }),
  );

  const hashes = new Map<string, string>();

  for (const row of rows) {
    const form = buildRenamedToolsForm(recordSchema.safeParse(JSON.parse(row.rule)).data);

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

function buildRenamedToolsForm(
  form: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> | null {
  const tools = z.array(z.string()).safeParse(form?.['tools']);

  if (
    form === undefined ||
    !tools.success ||
    !tools.data.some((tool) => findNewName(tool) !== null)
  ) {
    return null;
  }

  const renamed = [
    ...new Set(tools.data.map((tool) => (findNewName(tool) ?? tool).normalize('NFC'))),
  ].toSorted();

  return { ...form, tools: renamed };
}

// A frozen copy of the renames of the release that made this migration, so a later change to the
// tool name map never changes it.
const renamedTools: ReadonlyMap<string, string> = new Map([
  ['skill_read', 'skill.read'],
  ['skill_write', 'skill.write'],
  ['skill_reload', 'skill.reload'],
  ['skill_reload_all', 'skill.reload_all'],
  ['skill_vendor', 'skill.vendor'],
  ['prompt_read', 'prompt.read'],
  ['prompt_write', 'prompt.write'],
  ['web_fetch', 'web.fetch'],
  ['search', 'web.search'],
  ['listen', 'audio.listen'],
  ['device.addPackage', 'device.add_package'],
  ['device.sendToPage', 'device.send_to_page'],
  ['device.setIdle', 'device.set_idle'],
  ['tasks.list', 'task.list'],
  ['tasks.runs', 'task.list_runs'],
  ['tasks.definitions', 'task.list_definitions'],
  ['reminders.list', 'reminder.list'],
  ['devices.list', 'device.list'],
  ['devices.watch', 'device.watch'],
  ['proposals.pending', 'proposal.list_pending'],
  ['proposals.withdraw', 'proposal.withdraw'],
  ['places.list', 'place.list'],
  ['places.narrow', 'place.narrow'],
  ['places.propose', 'place.propose'],
  ['contacts.mark_known', 'contact.mark_known'],
  ['rules.list', 'rule.list'],
  ['rules.propose_mandate', 'rule.propose_mandate'],
  ['memory.usage', 'memory.list_unused'],
  ['memory.fold', 'memory.set_fold'],
  ['device.layouts', 'device.list_layouts'],
  ['mcp.servers', 'mcp.list_servers'],
  ['notebook.history', 'notebook.read_history'],
  ['coding.sessions', 'coding.list_sessions'],
  ['log.forget', 'forget.message'],
  ['forget.stuck', 'forget.list_stuck'],
]);

// The new name of a tool, or null for a name that no release renamed. A `/variant` suffix stays.
function findNewName(name: string): string | null {
  const slash = name.indexOf('/');
  const base = slash === -1 ? name : name.slice(0, slash);
  const variant = slash === -1 ? '' : name.slice(slash);
  const renamed = renamedTools.get(base);

  return renamed === undefined ? null : `${renamed}${variant}`;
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

function moveHashFields(value: unknown, hashes: HashMap): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => moveHashFields(item, hashes));
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        hashKeys.has(key) && typeof item === 'string'
          ? (hashes.get(item) ?? item)
          : moveHashFields(item, hashes),
      ]),
    );
  }

  return value;
}

async function rewriteSnapshotForms(tx: Transaction<unknown>): Promise<void> {
  const rows = await readQueryRows(
    sql`select snapshot_hash, form from definition_snapshots where form like ${'%"tools"%'}`,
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
      const nested = buildRenamedToolsForm(stored.data);

      return nested === null ? (buildRenamedToolsForm(entry) ?? entry) : { ...entry, rule: nested };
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

// A finished action keeps the tool it ran under. Its queued record follows an action that is not
// finished, so a rebuild of the actions from the log gives the same row.
async function rewriteActionTools(tx: Transaction<unknown>): Promise<void> {
  for (const [oldName, newName] of renamedTools) {
    await sql`update records set payload = json_set(payload, '$.tool', ${newName})
      where kind = 'action.queued'
        and json_extract(payload, '$.tool') = ${oldName}
        and json_extract(payload, '$.actionID') in (
          select action_id from actions where status in ('pending', 'unknown'))`.execute(tx);

    await sql`update actions set tool = ${newName}
      where tool = ${oldName} and status in ('pending', 'unknown')`.execute(tx);
  }
}

// The cap and usage queries match the tool of a call record, which is plain JSON beside the sealed
// fields. The action hash of a call or an ask covers its old tool name and its sealed arguments, so
// the record keeps that name in `hashedTool`, and an approval rebuilds the hash from it.
async function rewriteRecordTools(tx: Transaction<unknown>): Promise<void> {
  for (const [oldName, newName] of renamedTools) {
    const isOld = sql`(json_extract(payload, '$.tool') = ${oldName}
      or substr(json_extract(payload, '$.tool'), 1, ${oldName.length + 1}) = ${`${oldName}/`})`;

    const renamed = sql`${newName} || substr(json_extract(payload, '$.tool'), ${oldName.length + 1})`;

    await sql`update records set payload = json_set(payload, '$.tool', ${renamed})
      where kind not in ('action.queued', 'tool_called', 'policy.action_proposed') and ${isOld}`.execute(
      tx,
    );

    await sql`update records set payload = json_set(payload, '$.tool', ${renamed},
        '$.hashedTool', ${oldName})
      where kind in ('tool_called', 'policy.action_proposed') and ${isOld}`.execute(tx);
  }
}

const budgetPeriodsOfTools = ['day', 'month'];

// The budgets of a paid tool are named after it, so they move with it. Each row that names one
// follows, and the spend stays where it was. A budget in force that holds the new ID while another
// holds the old one keeps both, and each keeps its spend, so no stored limit is lost.
async function rewriteBudgets(tx: Transaction<unknown>): Promise<void> {
  const held = await readBudgetsInForceIDs(tx);

  for (const [oldTool, newTool] of renamedTools) {
    for (const period of budgetPeriodsOfTools) {
      const oldID = `${oldTool}-${period}`;
      const newID = `${newTool}-${period}`;

      if (held.has(oldID) && held.has(newID)) {
        continue;
      }

      const oldKey = `budget:${oldID}|`;
      const newKey = `budget:${newID}|`;

      await sql`update budget_charges set budget_id = ${newID},
        ledger_key = case when ledger_key is null then null
          else ${newKey} || substr(ledger_key, ${oldKey.length + 1}) end
        where budget_id = ${oldID}`.execute(tx);

      await sql`insert into spend_ledger (ledger_key, counter, unit, period_kind, period_start, amount)
        select ${newKey} || substr(ledger_key, ${oldKey.length + 1}), ${`budget:${newID}`}, unit,
          period_kind, period_start, amount
        from spend_ledger where counter = ${`budget:${oldID}`}
        on conflict (ledger_key) do update set amount = spend_ledger.amount + excluded.amount`.execute(
        tx,
      );

      await sql`delete from spend_ledger where counter = ${`budget:${oldID}`}`.execute(tx);

      await sql`update records set payload = json_set(payload, '$.ledgerKey',
          ${newKey} || substr(json_extract(payload, '$.ledgerKey'), ${oldKey.length + 1}))
        where kind = 'budget.charged' and json_extract(payload, '$.budgetID') = ${oldID}
          and json_extract(payload, '$.ledgerKey') is not null`.execute(tx);

      await sql`update records set payload = json_set(payload, '$.budgetID', ${newID})
        where kind = 'budget.charged' and json_extract(payload, '$.budgetID') = ${oldID}`.execute(
        tx,
      );
    }
  }

  await rewriteBudgetsInForce(tx, held);
}

async function readBudgetsInForceIDs(tx: Transaction<unknown>): Promise<ReadonlySet<string>> {
  const heldRows = await readQueryRows(
    sql`select budget_id from budgets_in_force`,
    tx,
    z.object({ budget_id: z.string() }),
  );

  return new Set(heldRows.map((row) => row.budget_id));
}

const budgetInForceSchema = z.object({
  budget_id: z.string(),
  counts: z.string(),
  limit_micros: z.number(),
  period: z.string(),
});

// A budget in force that counts the calls of a renamed tool counts them under the new name, with the
// hash that covers what it counts. One that is named after the tool takes the new name too, unless a
// budget already holds that name, and then it keeps its own, as the definitions parse does.
async function rewriteBudgetsInForce(
  tx: Transaction<unknown>,
  held: ReadonlySet<string>,
): Promise<void> {
  const rows = await readQueryRows(
    sql`select budget_id, counts, limit_micros, period from budgets_in_force
      where counts like 'tool:%'`,
    tx,
    budgetInForceSchema,
  );

  for (const row of rows) {
    const oldTool = row.counts.slice('tool:'.length);
    const newTool = renamedTools.get(oldTool);

    if (newTool === undefined) {
      continue;
    }

    const isNamedAfterTool = budgetPeriodsOfTools.some(
      (period) => row.budget_id === `${oldTool}-${period}`,
    );

    const builtInID = isNamedAfterTool
      ? `${newTool}${row.budget_id.slice(oldTool.length)}`
      : row.budget_id;

    const newID = held.has(builtInID) ? row.budget_id : builtInID;
    const counts = `tool:${newTool}`;

    const hash = buildSHA256(
      toCanonicalJSON({ counts, limitMicros: row.limit_micros, period: row.period }),
    );

    await sql`update budgets_in_force set budget_id = ${newID}, counts = ${counts}, hash = ${hash}
      where budget_id = ${row.budget_id}`.execute(tx);
  }
}
