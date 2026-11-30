import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { memoryWriterRemovalMigration } from './0054-memory-writer-removal-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: memoryWriterRemovalMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    runMigration: () => db.transaction().execute((tx) => memoryWriterRemovalMigration.up(tx)),
    writeSnapshot: async (hash: string, form: object) => {
      await sql`insert into personas (persona_version, instructions) values ('p1', 'Persona.') on conflict do nothing`.execute(
        db,
      );

      await sql`insert into definition_snapshots (snapshot_hash, persona_version, policy_hash, form, label, created_at)
        values (${hash}, 'p1', 'h1', ${JSON.stringify(form)}, 'rev', 1)`.execute(db);
    },
    readForm: async (hash: string): Promise<unknown> => {
      const rows = await readQueryRows(
        sql`select form from definition_snapshots where snapshot_hash = ${hash}`,
        db,
        z.object({ form: z.string() }),
      );

      const form: unknown = JSON.parse(rows[0]?.form ?? 'null');

      return form;
    },
  };
}

test('it removes the instruction override of the session prompt and keeps its other parts', async () => {
  const ctx = await setupTest();

  await ctx.writeSnapshot('s1', {
    prompts: {
      session: { parts: { instruction: 'Be brief.', safety: 'Stay safe.' }, template: null },
      task: { parts: { intro: 'Hello.' }, template: null },
    },
  });

  await ctx.runMigration();

  const form = await ctx.readForm('s1');

  expect(form).toStrictEqual({
    prompts: {
      session: { parts: { safety: 'Stay safe.' }, template: null },
      task: { parts: { intro: 'Hello.' }, template: null },
    },
  });
});

test('it clears a session template that names the instruction part', async () => {
  const ctx = await setupTest();

  await ctx.writeSnapshot('s1', {
    prompts: {
      session: {
        parts: { safety: 'Stay safe.' },
        template: '{{ persona }}{{ parts.instruction }}{{ parts.safety }}',
      },
    },
  });

  await ctx.runMigration();

  const form = await ctx.readForm('s1');

  expect(form).toStrictEqual({
    prompts: { session: { parts: { safety: 'Stay safe.' }, template: null } },
  });
});

test('it removes the session override that only held the instruction', async () => {
  const ctx = await setupTest();

  await ctx.writeSnapshot('s1', {
    persona: 'p1',
    prompts: { session: { parts: { instruction: 'Be brief.' }, template: null } },
  });

  await ctx.runMigration();

  const form = await ctx.readForm('s1');

  expect(form).toStrictEqual({ persona: 'p1' });
});

test('it removes the instruction part of an approved session override', async () => {
  const ctx = await setupTest();

  await sql`insert into prompt_approvals (approval_id, proposal_id, prompt_id, thread, entry, files, state, approved_at, updated_at)
    values ('a1', 'p1', 'session', null,
      ${JSON.stringify({ instruction: 'prompts/instruction.md', safety: 'prompts/safety.md' })},
      ${JSON.stringify([
        { path: 'prompts/instruction.md', text: 'Be brief.' },
        { path: 'prompts/safety.md', text: 'Stay safe.' },
      ])},
      'current', 1, 1)`.execute(ctx.db);

  await ctx.runMigration();

  const rows = await sql`select entry, files from prompt_approvals`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    {
      entry: JSON.stringify({ safety: 'prompts/safety.md' }),
      files: JSON.stringify([{ path: 'prompts/safety.md', text: 'Stay safe.' }]),
    },
  ]);
});
