import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { recordAttachmentsMigration } from './0015-record-attachments-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: recordAttachmentsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 15', () => {
  expect(nixieSchema.migrations.indexOf(recordAttachmentsMigration) + 1).toBe(15);
});

test('it keeps an attachment as it is when it runs again', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload, key_id,
    sealed) values (1, 1767225600000, 'owner_message', 'snapshot-a', '{}', 'key-a',
    x'00')`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => recordAttachmentsMigration.up(tx));

  await sql`insert into record_attachments (sequence, position, sealed)
    values (1, 0, x'0102')`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => recordAttachmentsMigration.up(tx));

  const rows = await sql`select sequence, position, hex(sealed) as sealed
    from record_attachments`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ sequence: 1, position: 0, sealed: '0102' }]);
});

test('it refuses an update of an attachment', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload, key_id,
    sealed) values (1, 1767225600000, 'owner_message', 'snapshot-a', '{}', 'key-a',
    x'00')`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => recordAttachmentsMigration.up(tx));

  await sql`insert into record_attachments (sequence, position, sealed)
    values (1, 0, x'0102')`.execute(ctx.db);

  const update = sql`update record_attachments set sealed = x'03'`.execute(ctx.db);

  await Promise.allSettled([update]);

  await expect(update).rejects.toThrowWithMessage(Error, 'record attachments are append-only');
});

test('it refuses a delete of an attachment', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload, key_id,
    sealed) values (1, 1767225600000, 'owner_message', 'snapshot-a', '{}', 'key-a',
    x'00')`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => recordAttachmentsMigration.up(tx));

  await sql`insert into record_attachments (sequence, position, sealed)
    values (1, 0, x'0102')`.execute(ctx.db);

  const remove = sql`delete from record_attachments`.execute(ctx.db);

  await Promise.allSettled([remove]);

  await expect(remove).rejects.toThrowWithMessage(Error, 'record attachments are append-only');
});
