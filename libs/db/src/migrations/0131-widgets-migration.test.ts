import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { widgetsMigration } from './0131-widgets-migration';

test('it creates the widget tables once and keeps the project reader gate', async () => {
  const ctx = await createMigrationTestDB({ before: widgetsMigration });

  onTestFinished(() => ctx[Symbol.asyncDispose]());

  const upgrade = () => ctx.db.transaction().execute((tx) => widgetsMigration.up(tx));

  await upgrade();
  await upgrade();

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
