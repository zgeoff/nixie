import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { widgetLayoutsMigration } from './0130-widget-layouts-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: widgetLayoutsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;
  const upgrade = () => db.transaction().execute((tx) => widgetLayoutsMigration.up(tx));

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
