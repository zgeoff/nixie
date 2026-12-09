import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { seedForeignRecord } from './seed-foreign-record';
import { startTestBudgets } from './start-test-budgets';

test('it writes the record on the thread of task-1 with its kind and payload', async () => {
  const ctx = await startTestBudgets();

  await seedForeignRecord(ctx.writer, 'task.meter_read', { taskRunID: 'run-1' });

  const rows = await sql`select kind, thread, payload from records`.execute(ctx.writer.db);

  expect(rows.rows).toStrictEqual([
    { kind: 'task.meter_read', thread: 'task-1', payload: '{"taskRunID":"run-1"}' },
  ]);
});
