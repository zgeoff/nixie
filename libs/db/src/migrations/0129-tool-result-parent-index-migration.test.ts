import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  return { db: testDB.db };
}

test('it looks up the first result and completion of each recall call by parent', async () => {
  const ctx = await setupTest();

  const plan = await readQueryRows(
    sql`explain query plan
      select (select min(returned.sequence) from records as returned
                where returned.kind = 'tool_result' and returned.parent = called.sequence),
             exists (select 1 from records as finished
                where finished.kind = 'tool_result' and finished.parent = called.sequence)
      from records as called
      where called.kind = 'tool_called' and json_extract(called.payload, '$.tool') = 'memory.recall'`,
    ctx.db,
    z.object({ detail: z.string() }),
  );

  expect(plan.map((row) => row.detail)).toStrictEqual(
    expect.arrayContaining([
      expect.stringMatching(/SEARCH returned .*records_by_tool_result_parent .*parent=/u),
      expect.stringMatching(/SEARCH finished .*records_by_tool_result_parent .*parent=/u),
    ]),
  );
});
