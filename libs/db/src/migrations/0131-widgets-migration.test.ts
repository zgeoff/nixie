import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { widgetsMigration } from './0131-widgets-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: widgetsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;
  const upgrade = () => db.transaction().execute((tx) => widgetsMigration.up(tx));

  return { db, upgrade };
}

test('it clears legacy content and saved layouts but keeps the grid', async () => {
  const ctx = await setupTest();

  await sql`insert into device_layouts values ('desk', 1, 20)`.execute(ctx.db);
  await sql`insert into device_regions values ('desk','next',2)`.execute(ctx.db);

  await sql`insert into device_saved_layouts values ('day','desk','Morning',1,'{}',20)`.execute(
    ctx.db,
  );

  await ctx.upgrade();

  const regions = await sql`select * from device_regions`.execute(ctx.db);
  const layouts = await sql`select * from device_saved_layouts`.execute(ctx.db);
  const grid = await sql`select * from device_layouts`.execute(ctx.db);

  expect(regions.rows).toStrictEqual([]);
  expect(layouts.rows).toStrictEqual([]);
  expect(grid.rows).toStrictEqual([{ device_id: 'desk', layout_sequence: 1, updated_at: 20 }]);
});

test('it rolls back the widget tables and region reset together if clearing layouts fails', async () => {
  const ctx = await setupTest();

  await sql`insert into device_layouts values ('desk', 1, 20)`.execute(ctx.db);
  await sql`insert into device_regions values ('desk','next',2)`.execute(ctx.db);

  await sql`insert into device_saved_layouts values ('day','desk','Morning',1,'{}',20)`.execute(
    ctx.db,
  );

  await sql`create trigger stop_reset before delete on device_saved_layouts begin select raise(abort,'reset failed'); end`.execute(
    ctx.db,
  );

  const run = ctx.upgrade();

  await Promise.allSettled([run]);

  const regions = await sql`select region from device_regions`.execute(ctx.db);
  const layouts = await sql`select * from device_saved_layouts`.execute(ctx.db);

  const tables = await sql`select name from sqlite_schema where name='device_widgets'`.execute(
    ctx.db,
  );

  await expect(run).rejects.toThrow('reset failed');

  expect(regions.rows).toStrictEqual([{ region: 'next' }]);

  expect(layouts.rows).toStrictEqual([
    {
      saved_id: 'day',
      device_id: 'desk',
      name: 'Morning',
      layout_sequence: 1,
      regions: '{}',
      saved_at: 20,
    },
  ]);

  expect(tables.rows).toStrictEqual([]);
});

test('it creates the widget tables in the first migration after project storage', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const tables =
    await sql`select name from sqlite_schema where type='table' and name in ('device_widgets','widget_instances','project_copies') order by name`.execute(
      ctx.db,
    );

  expect(tables.rows).toStrictEqual([
    { name: 'device_widgets' },
    { name: 'project_copies' },
    { name: 'widget_instances' },
  ]);

  expect(nixieSchema.migrations.indexOf(widgetsMigration) + 1).toBe(131);
});
