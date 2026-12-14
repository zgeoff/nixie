import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { seedLegacyRegion } from './seed-legacy-region';
import { startTestLog } from './start-test-log';

test('it sets a legacy region pointer for the layout upgrade', async () => {
  const ctx = await startTestLog();

  await seedLegacyRegion(ctx.writer);

  const rows = await sql`select * from device_regions`.execute(ctx.writer.db);

  expect(rows.rows).toStrictEqual([{ device_id: 'hall', region: 'weather', shown_sequence: 5 }]);
});
