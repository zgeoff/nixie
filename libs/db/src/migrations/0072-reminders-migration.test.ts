import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { remindersMigration } from './0072-reminders-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    writeVersion: async (hash: string, id: string, form: object, files: object = {}) => {
      await sql`insert into task_definition_versions (definition_hash, definition_id, form, files)
        values (${hash}, ${id}, ${JSON.stringify(form)}, ${JSON.stringify(files)})`.execute(db);
    },
    writeArmed: async (id: string, hash: string | null, target: string) => {
      await sql`insert into trigger_definitions
        (definition_id, source_id, definition_hash, target, trigger, after, updated_sequence)
        values (${id}, 'schedule', ${hash}, ${target}, '{"at":"2027-01-01T00:00:00Z"}', 0, 1)`.execute(
        db,
      );
    },
    writeRuntimeChange: async (changeID: string, id: string, hash: string, state: string) => {
      await sql`insert into runtime_task_definitions
        (change_id, short_id, definition_id, operation, definition_hash, caller, state,
         changed_sequence, updated_sequence)
        values (${changeID}, ${`s-${changeID}`}, ${id}, 'add', ${hash}, 'conversation', ${state}, 1, 1)`.execute(
        db,
      );
    },
    runMigration: () => db.transaction().execute((tx) => remindersMigration.up(tx)),
    readMoves: () =>
      readQueryRows(
        sql`select definition_id, name, note, trigger, source, change_id from reminder_moves
          order by definition_id`,
        db,
        z.object({
          definition_id: z.string(),
          name: z.string(),
          note: z.string(),
          trigger: z.string(),
          source: z.string(),
          change_id: z.string().nullable(),
        }),
      ),
    readReminderVersions: () =>
      readQueryRows(
        sql`select reminder_hash, name, note, trigger from reminder_versions order by reminder_hash`,
        db,
        z.object({
          reminder_hash: z.string(),
          name: z.string(),
          note: z.string(),
          trigger: z.string(),
        }),
      ),
    readTaskVersionHashes: async () => {
      const rows = await readQueryRows(
        sql`select definition_hash from task_definition_versions order by definition_hash`,
        db,
        z.object({ definition_hash: z.string() }),
      );

      return rows.map((row) => row.definition_hash);
    },
  };
}

test('it moves the schema to version 72, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(remindersMigration) + 1).toBe(72);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(72);
});

test('it keeps the version of a conversation definition as a reminder version and removes it from the definitions', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('c'.repeat(64), 'water-the-tomatoes', {
    name: 'Water the tomatoes',
    brief: 'Water the tomatoes.',
    target: 'conversation',
    enabled: true,
    trigger: { at: '2027-01-01T00:00:00Z' },
  });

  await ctx.runMigration();

  const versions = await ctx.readReminderVersions();
  const hashes = await ctx.readTaskVersionHashes();

  expect(versions).toStrictEqual([
    {
      reminder_hash: 'c'.repeat(64),
      name: 'Water the tomatoes',
      note: 'Water the tomatoes.',
      trigger: '{"at":"2027-01-01T00:00:00Z"}',
    },
  ]);

  expect(hashes).toStrictEqual([]);
});

test('it stages a repo move for an armed conversation definition with no runtime change', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('c'.repeat(64), 'water-the-tomatoes', {
    name: 'Water the tomatoes',
    brief: 'Water the tomatoes.',
    target: 'conversation',
    enabled: true,
    trigger: { at: '2027-01-01T00:00:00Z' },
  });

  await ctx.writeArmed('water-the-tomatoes', 'c'.repeat(64), 'conversation');
  await ctx.runMigration();

  const moves = await ctx.readMoves();

  expect(moves).toStrictEqual([
    {
      definition_id: 'water-the-tomatoes',
      name: 'Water the tomatoes',
      note: 'Water the tomatoes.',
      trigger: '{"at":"2027-01-01T00:00:00Z"}',
      source: 'repo',
      change_id: null,
    },
  ]);
});

test('it stages a runtime move with the change that holds the definition in force', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('c'.repeat(64), 'water-the-tomatoes', {
    name: 'Water the tomatoes',
    brief: 'Water the tomatoes.',
    target: 'conversation',
    enabled: true,
    trigger: { at: '2027-01-01T00:00:00Z' },
  });

  await ctx.writeArmed('water-the-tomatoes', 'c'.repeat(64), 'conversation');
  await ctx.writeRuntimeChange('change-1', 'water-the-tomatoes', 'c'.repeat(64), 'in_force');
  await ctx.runMigration();

  const [move] = await ctx.readMoves();

  expect(move).toMatchObject({ source: 'runtime', change_id: 'change-1' });
});

test('it stages no move for a withdrawn or a task-target definition', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('c'.repeat(64), 'water-the-tomatoes', {
    name: 'Water the tomatoes',
    brief: 'Water the tomatoes.',
    target: 'conversation',
    enabled: true,
    trigger: { at: '2027-01-01T00:00:00Z' },
  });

  await ctx.writeArmed('water-the-tomatoes', null, 'conversation');
  await ctx.writeArmed('feed-the-cat', 'd'.repeat(64), 'task');
  await ctx.runMigration();

  const moves = await ctx.readMoves();

  expect(moves).toStrictEqual([]);
});

test('it removes a conversation definition from a seed record and a snapshot form', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('c'.repeat(64), 'water-the-tomatoes', {
    name: 'Water the tomatoes',
    brief: 'Water the tomatoes.',
    target: 'conversation',
    enabled: true,
    trigger: { at: '2027-01-01T00:00:00Z' },
  });

  await ctx.writeVersion('d'.repeat(64), 'feed-the-cat', { name: 'Feed', target: 'task' });

  await sql`insert into personas (persona_version, instructions) values ('p1', 'persona')`.execute(
    ctx.db,
  );

  await sql`insert into definition_snapshots
    (snapshot_hash, persona_version, policy_hash, form, label, created_at)
    values ('snap', 'p1', 'policy', ${JSON.stringify({
      tasks: [
        { hash: 'c'.repeat(64), id: 'water-the-tomatoes', origin: 'definitions' },
        { hash: 'd'.repeat(64), id: 'feed-the-cat', origin: 'definitions' },
      ],
    })}, 'label', 1)`.execute(ctx.db);

  await sql`insert into records (recorded_at, kind, snapshot_hash, payload)
    values (1, 'definitions_seeded', 'snap', ${JSON.stringify({
      repoTasks: [
        { id: 'water-the-tomatoes', hash: 'c'.repeat(64) },
        { id: 'feed-the-cat', hash: 'd'.repeat(64) },
      ],
    })})`.execute(ctx.db);

  await ctx.runMigration();

  const records = await readQueryRows(
    sql`select payload from records where kind = 'definitions_seeded'`,
    ctx.db,
    z.object({ payload: z.string() }),
  );

  const snapshots = await readQueryRows(
    sql`select form from definition_snapshots where snapshot_hash = 'snap'`,
    ctx.db,
    z.object({ form: z.string() }),
  );

  const [newHash] = await ctx.readTaskVersionHashes();

  expect(newHash).not.toBe('d'.repeat(64));

  expect(records.map((row) => z.unknown().parse(JSON.parse(row.payload)))).toStrictEqual([
    { repoTasks: [{ id: 'feed-the-cat', hash: newHash }] },
  ]);

  expect(snapshots.map((row) => z.unknown().parse(JSON.parse(row.form)))).toStrictEqual([
    { tasks: [{ hash: newHash, id: 'feed-the-cat', origin: 'definitions' }] },
  ]);
});

test('it leaves no stored form or text of a definition with a target key', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion(
    'd'.repeat(64),
    'feed-the-cat',
    { name: 'Feed', brief: 'Feed the cat.', target: 'task' },
    { 'tasks/feed-the-cat/task.yaml': 'name: Feed\ntarget: task\nbrief: x\n' },
  );

  await ctx.runMigration();

  const rows = await readQueryRows(
    sql`select form, files from task_definition_versions`,
    ctx.db,
    z.object({ form: z.string(), files: z.string() }),
  );

  expect(rows).toStrictEqual([
    {
      form: '{"brief":"Feed the cat.","name":"Feed"}',
      files: String.raw`{"tasks/feed-the-cat/task.yaml":"name: Feed\nbrief: x\n"}`,
    },
  ]);
});

test('it drops the target line of a rendered task.yaml whose brief holds a lone surrogate, and keeps the surrogate', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion(
    'd'.repeat(64),
    'feed-the-cat',
    { name: 'Feed', brief: 'note\uD800end', target: 'task' },
    { 'tasks/feed-the-cat/task.yaml': 'name: Feed\nbrief: note\uD800end\ntarget: task\n' },
  );

  await ctx.runMigration();

  const rows = await readQueryRows(
    sql`select files from task_definition_versions`,
    ctx.db,
    z.object({ files: z.string() }),
  );

  expect(
    rows.map((row) => z.record(z.string(), z.string()).parse(JSON.parse(row.files))),
  ).toStrictEqual([{ 'tasks/feed-the-cat/task.yaml': 'name: Feed\nbrief: note\uD800end\n' }]);
});

test('it keeps the text of a hand-written task.yaml that holds a target line', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion(
    'd'.repeat(64),
    'feed-the-cat',
    { name: 'Feed', brief: 'Feed the cat.', target: 'task' },
    { 'tasks/feed-the-cat/task.yaml': '# the morning feed\nname: Feed\ntarget: task\nbrief: x\n' },
  );

  await ctx.runMigration();

  const rows = await readQueryRows(
    sql`select files from task_definition_versions`,
    ctx.db,
    z.object({ files: z.string() }),
  );

  expect(rows).toStrictEqual([
    {
      files: String.raw`{"tasks/feed-the-cat/task.yaml":"# the morning feed\nname: Feed\ntarget: task\nbrief: x\n"}`,
    },
  ]);
});

test('it runs twice with the same outcome', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('c'.repeat(64), 'water-the-tomatoes', {
    name: 'Water the tomatoes',
    brief: 'Water the tomatoes.',
    target: 'conversation',
    enabled: true,
    trigger: { at: '2027-01-01T00:00:00Z' },
  });

  await ctx.writeVersion('d'.repeat(64), 'feed-the-cat', { name: 'Feed', target: 'task' });
  await ctx.runMigration();

  const first = await ctx.readTaskVersionHashes();

  await ctx.runMigration();

  const second = await ctx.readTaskVersionHashes();

  expect(second).toStrictEqual(first);
});

test('it repoints every column, record and projection row that names an old hash', async () => {
  const ctx = await setupTest();

  const oldHash = 'a'.repeat(64);
  const otherOldHash = 'b'.repeat(64);
  const instructions = 'Feed the cat\r\nwell.\n\n';

  await ctx.writeVersion(
    oldHash,
    'feed-the-cat',
    { name: 'Feed', brief: 'Feed the cat.', target: 'task', enabled: true },
    { 'tasks/feed-the-cat/instructions.md': instructions },
  );

  await sql`insert into personas (persona_version, instructions) values ('p1', 'persona')`.execute(
    ctx.db,
  );

  await sql`insert into definition_snapshots
    (snapshot_hash, persona_version, policy_hash, form, label, created_at)
    values ('snap', 'p1', 'policy', ${JSON.stringify({
      tasks: [{ hash: oldHash, id: 'feed-the-cat', origin: 'definitions' }],
    })}, 'label', 1)`.execute(ctx.db);

  await sql`insert into runtime_task_definitions
    (change_id, short_id, definition_id, operation, definition_hash, previous_hash, base_hash,
     definitions_hash, caller, state, changed_sequence, updated_sequence)
    values ('c1', 's1', 'feed-the-cat', 'change', ${oldHash}, ${otherOldHash}, ${oldHash},
      ${oldHash}, 'owner', 'in_force', 1, 1)`.execute(ctx.db);

  await ctx.writeArmed('feed-the-cat', oldHash, 'task');

  for (const kind of [
    'task.definition_set',
    'task.run_opened',
    'trigger.fired',
    'trigger.armed',
    'definition.changed',
    'definition.settled',
  ]) {
    await sql`insert into records (recorded_at, kind, snapshot_hash, payload)
      values (1, ${kind}, 'snap', ${JSON.stringify({ hash: oldHash, definitionHash: oldHash, note: `quotes ${oldHash}` })})`.execute(
      ctx.db,
    );
  }

  await sql`insert into tasks (task_id, is_conversation, state, read_cursor, last_inbox_sequence,
    committed_steps, step_errors, claimable_at, created_sequence, updated_sequence, step_hop,
    pause_requested, definition_id, definition_hash)
    values ('t1', 0, 'ready', 0, 0, 0, 0, 0, 1, 1, 0, 0, 'feed-the-cat', ${oldHash})`.execute(
    ctx.db,
  );

  await sql`insert into projection_changes (sequence, projection, row_key, row)
    values (1, 'tasks', 't1', ${JSON.stringify({ definition_hash: oldHash })})`.execute(ctx.db);

  await ctx.runMigration();

  const sha = new Bun.CryptoHasher('sha256');

  sha.update('Feed the cat\nwell.\n');

  const parts = `{"form":{"brief":"Feed the cat.","enabled":true,"name":"Feed"},"id":"feed-the-cat","instructions":"${sha.digest('hex')}","step":null}`;

  const expected = new Bun.CryptoHasher('sha256').update(parts).digest('hex');

  const tables = await Promise.all([
    sql`select definition_hash from task_definition_versions`.execute(ctx.db),
    sql`select definition_hash from tasks`.execute(ctx.db),
    sql`select definition_hash, previous_hash, base_hash, definitions_hash from runtime_task_definitions`.execute(
      ctx.db,
    ),
    sql`select definition_hash from trigger_definitions`.execute(ctx.db),
    sql`select payload from records where kind != 'definitions_seeded'`.execute(ctx.db),
    sql`select row from projection_changes`.execute(ctx.db),
    sql`select form from definition_snapshots`.execute(ctx.db),
  ]);

  const everything = JSON.stringify(tables.map((table) => table.rows));
  const withoutQuotes = everything.replaceAll(`quotes ${oldHash}`, '');

  const snapshots = await sql`select snapshot_hash from definition_snapshots`.execute(ctx.db);

  expect(withoutQuotes.includes(oldHash)).toBeFalse();
  expect(withoutQuotes.split(expected)).toHaveLength(21);
  expect(everything.includes(`quotes ${oldHash}`)).toBeTrue();
  expect(snapshots.rows).toStrictEqual([{ snapshot_hash: 'snap' }]);
});
