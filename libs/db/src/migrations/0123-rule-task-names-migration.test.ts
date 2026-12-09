import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { ruleTaskNamesMigration } from './0123-rule-task-names-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    writeVersion: async (hash: string, rule: unknown) => {
      await sql`insert into rule_versions (rule_hash, rule) values (${hash}, ${JSON.stringify(rule)})`.execute(
        db,
      );
    },
    writeRecord: async (kind: string, payload: unknown, actionHash: string | null = null) => {
      await sql`insert into records (recorded_at, kind, action_hash, snapshot_hash, payload)
        values (1, ${kind}, ${actionHash}, 'snapshot', ${JSON.stringify(payload)})`.execute(db);
    },
    writeSnapshot: async (hash: string, form: unknown) => {
      await sql`insert or ignore into personas (persona_version, instructions)
        values ('p1', 'persona')`.execute(db);

      await sql`insert into definition_snapshots
        (snapshot_hash, persona_version, policy_hash, form, label, created_at)
        values (${hash}, 'p1', ${`policy-${hash}`}, ${JSON.stringify(form)}, 'label', 1)`.execute(
        db,
      );
    },
    hashText: (text: string) => {
      const hasher = new Bun.CryptoHasher('sha256');

      hasher.update(text);

      return hasher.digest('hex');
    },
    runMigration: () => db.transaction().execute((tx) => ruleTaskNamesMigration.up(tx)),
    readVersions: () =>
      readQueryRows(
        sql`select rule_hash, rule from rule_versions order by rule_hash`,
        db,
        z.object({ rule_hash: z.string(), rule: z.string() }),
      ),
  };
}

test('it moves the schema to version 123, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(ruleTaskNamesMigration) + 1).toBe(123);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(123);
});

test('it renames definitions to tasks and the condition variable definition to task, in place, under the hash of the canonical JSON', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('a'.repeat(64), {
    id: 'r',
    outcome: 'ask',
    contexts: ['task'],
    definitions: ['nightly-sweep'],
    cel: 'definition == "nightly-sweep" && args.definition != "definition"',
    note: 'n',
  });

  await ctx.runMigration();

  const versions = await ctx.readVersions();

  expect(versions).toStrictEqual([
    {
      rule_hash: ctx.hashText(
        String.raw`{"cel":"task == \"nightly-sweep\" && args.definition != \"definition\"","contexts":["task"],"id":"r","note":"n","outcome":"ask","tasks":["nightly-sweep"]}`,
      ),
      rule: JSON.stringify({
        id: 'r',
        outcome: 'ask',
        contexts: ['task'],
        tasks: ['nightly-sweep'],
        cel: 'task == "nightly-sweep" && args.definition != "definition"',
        note: 'n',
      }),
    },
  ]);
});

test('it renames a rule whose only old name is in its condition', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('a'.repeat(64), {
    id: 'r',
    outcome: 'allow',
    cel: 'definition.startsWith("tidy")',
    note: 'n',
  });

  await ctx.runMigration();

  const [version] = await ctx.readVersions();

  expect(JSON.parse(version?.rule ?? '{}')).toStrictEqual({
    id: 'r',
    outcome: 'allow',
    cel: 'task.startsWith("tidy")',
    note: 'n',
  });
});

test.each([
  ['no old name', { id: 'r', outcome: 'allow', tools: ['mail.send'] }],
  [
    'a field and a string named definition',
    { id: 'r', outcome: 'ask', cel: 'args.definition == "definition"', note: 'n' },
  ],
  [
    'a macro variable named definition',
    { id: 'r', outcome: 'ask', cel: 'effects.exists(definition, definition == "send")', note: 'n' },
  ],
])('it leaves a rule with %s as it is, with its hash', async (_title, rule) => {
  const ctx = await setupTest();

  await ctx.writeVersion('b'.repeat(64), rule);
  await ctx.runMigration();

  const versions = await ctx.readVersions();

  expect(versions).toStrictEqual([{ rule_hash: 'b'.repeat(64), rule: JSON.stringify(rule) }]);
});

test('it repoints every column that holds the hash of a renamed rule', async () => {
  const ctx = await setupTest();

  const old = 'a'.repeat(64);

  await ctx.writeVersion(old, { id: 'r', outcome: 'ask', definitions: ['x'] });
  await ctx.writeSnapshot('snap', {});

  await sql`insert into rules (rule_id, revision, rule_hash, origin, created_at, updated_at)
    values ('r', 1, ${old}, 'nixie', 1, 1)`.execute(ctx.db);

  await sql`insert into rule_revisions (rule_id, revision, rule_hash, created_at)
    values ('r', 1, ${old}, 1)`.execute(ctx.db);

  await sql`insert into definition_rules (rule_id, rule_hash, path)
    values ('r', ${old}, 'rules.yaml')`.execute(ctx.db);

  await sql`insert into seeded_rules (rule_id, rule_hash) values ('r', ${old})`.execute(ctx.db);

  await sql`insert into runtime_rules (change_id, rule_id, rule_hash, state, base_hash,
      definitions_hash, changed_by, reason, changed_at, updated_at)
    values ('c1', 'r', ${old}, 'in_force', ${old}, ${old}, 'owner', 'why', 1, 1)`.execute(ctx.db);

  await sql`insert into snapshot_rules (snapshot_hash, rule_id, revision, rule_hash)
    values ('snap', 'r', 1, ${old})`.execute(ctx.db);

  await sql`insert into proposals (proposal_id, short_id, family, kind, risk_class, action_hash,
      rule_hash, cause, created_sequence, created_at, lapses_at, state)
    values ('p1', 's1', 'action', 'action', 'routine', 'act', ${old}, 'ask_rule', 1, 1, 9,
      'pending')`.execute(ctx.db);

  await ctx.runMigration();

  const [version] = await ctx.readVersions();

  const hash = version?.rule_hash;

  const held = await sql`select
    (select rule_hash from rules) as rules,
    (select rule_hash from rule_revisions) as revisions,
    (select rule_hash from definition_rules) as definitions,
    (select rule_hash from seeded_rules) as seeded,
    (select rule_hash from runtime_rules) as runtime,
    (select base_hash from runtime_rules) as base,
    (select definitions_hash from runtime_rules) as definitionsHash,
    (select rule_hash from snapshot_rules) as snapshot,
    (select rule_hash from proposals) as proposals`.execute(ctx.db);

  expect(held.rows).toStrictEqual([
    {
      rules: hash,
      revisions: hash,
      definitions: hash,
      seeded: hash,
      runtime: hash,
      base: hash,
      definitionsHash: hash,
      snapshot: hash,
      proposals: hash,
    },
  ]);
});

test('it rewrites the rule hash of each record payload and the hash of a rule proposal', async () => {
  const ctx = await setupTest();

  const old = 'a'.repeat(64);
  const other = 'd'.repeat(64);

  await ctx.writeVersion(old, { id: 'r', outcome: 'ask', definitions: ['x'] });

  const oldProposal = ctx.hashText(JSON.stringify([{ after: old, before: other, ruleID: 'r' }]));

  await ctx.writeRecord(
    'rules.change_proposed',
    {
      proposalID: 'p',
      proposalHash: oldProposal,
      changes: [
        {
          ruleID: 'r',
          before: { hash: other, sentence: 's' },
          after: { hash: old, sentence: 't' },
        },
      ],
      fields: [],
    },
    oldProposal,
  );

  await ctx.writeRecord('rules.runtime_changed', {
    changeID: 'c',
    ruleID: 'r',
    ruleHash: old,
    sentence: null,
    changedBy: 'owner',
    reason: 'why',
  });

  await sql`insert into closed_rule_proposals (proposal_hash) values (${oldProposal})`.execute(
    ctx.db,
  );

  await ctx.runMigration();

  const [version] = await ctx.readVersions();

  const newProposal = ctx.hashText(
    JSON.stringify([{ after: version?.rule_hash, before: other, ruleID: 'r' }]),
  );

  const rows = await sql`select kind, payload, action_hash from records order by sequence`.execute(
    ctx.db,
  );

  const closed = await sql`select proposal_hash from closed_rule_proposals`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    {
      kind: 'rules.change_proposed',
      payload: JSON.stringify({
        proposalID: 'p',
        proposalHash: newProposal,
        changes: [
          {
            ruleID: 'r',
            before: { hash: other, sentence: 's' },
            after: { hash: version?.rule_hash, sentence: 't' },
          },
        ],
        fields: [],
      }),
      action_hash: newProposal,
    },
    {
      kind: 'rules.runtime_changed',
      payload: JSON.stringify({
        changeID: 'c',
        ruleID: 'r',
        ruleHash: version?.rule_hash,
        sentence: null,
        changedBy: 'owner',
        reason: 'why',
      }),
      action_hash: null,
    },
  ]);

  expect(closed.rows).toStrictEqual([{ proposal_hash: newProposal }]);
});

test('it rewrites the rule hashes of a mandate record and keeps its action hash', async () => {
  const ctx = await setupTest();

  const old = 'a'.repeat(64);
  const other = 'd'.repeat(64);

  await ctx.writeVersion(old, { id: 'r', outcome: 'allow', definitions: ['x'] });

  await ctx.writeRecord(
    'rules.mandate_proposed',
    {
      proposalID: 'p',
      shortID: 's',
      mandateID: 'm',
      ruleHashes: [old, other],
      actionHash: 'e'.repeat(64),
      riskClass: 'always_ask',
      expires: 9,
      proposedBy: 'nixie',
    },
    'e'.repeat(64),
  );

  await ctx.runMigration();

  const [version] = await ctx.readVersions();
  const rows = await sql`select payload, action_hash from records`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    {
      payload: JSON.stringify({
        proposalID: 'p',
        shortID: 's',
        mandateID: 'm',
        ruleHashes: [version?.rule_hash, other],
        actionHash: 'e'.repeat(64),
        riskClass: 'always_ask',
        expires: 9,
        proposedBy: 'nixie',
      }),
      action_hash: 'e'.repeat(64),
    },
  ]);
});

test('it rewrites each rule of a snapshot form and keeps its hashes', async () => {
  const ctx = await setupTest();

  await ctx.writeSnapshot('hash-a', {
    policy: {
      rules: [
        {
          id: 'r',
          revision: 1,
          sentence: 's',
          rule: {
            cel: 'definition == "x"',
            definitions: ['x'],
            id: 'r',
            note: 'n',
            outcome: 'ask',
          },
        },
        { id: 'q', revision: 2, sentence: 't', rule: { id: 'q', outcome: 'allow' } },
      ],
      tools: [],
    },
  });

  await ctx.runMigration();

  const rows = await sql`select snapshot_hash, policy_hash, form from definition_snapshots`.execute(
    ctx.db,
  );

  expect(rows.rows).toStrictEqual([
    {
      snapshot_hash: 'hash-a',
      policy_hash: 'policy-hash-a',
      form: String.raw`{"policy":{"rules":[{"id":"r","revision":1,"rule":{"cel":"task == \"x\"","id":"r","note":"n","outcome":"ask","tasks":["x"]},"sentence":"s"},{"id":"q","revision":2,"rule":{"id":"q","outcome":"allow"},"sentence":"t"}],"tools":[]}}`,
    },
  ]);
});
