import { buildOwner } from '@heynixie/storage';
import type { Kysely } from 'kysely';

export interface HarnessTables {
  readonly test_actions: {
    action_id: string;
    short_id: string;
    operation: string;
    actor_json: string;
    cause_json: string;
    asked_at_ms: number;
    input_json: string | null;
    result_json: string;
    runs: number;
  };
  readonly test_receiver_writes: { notice_action_id: string };
}

// The fake action records and receiver writes the questions tests keep beside the kernel's tables.
export const HARNESS_OWNER = buildOwner<HarnessTables>('test', [
  { name: 'create-test-tables', up: createHarnessTables },
]);

async function createHarnessTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('test_actions')
    .addColumn('action_id', 'text', (column) => column.primaryKey())
    .addColumn('short_id', 'text', (column) => column.notNull())
    .addColumn('operation', 'text', (column) => column.notNull())
    .addColumn('actor_json', 'text', (column) => column.notNull())
    .addColumn('cause_json', 'text', (column) => column.notNull())
    .addColumn('asked_at_ms', 'integer', (column) => column.notNull())
    .addColumn('input_json', 'text')
    .addColumn('result_json', 'text', (column) => column.notNull())
    .addColumn('runs', 'integer', (column) => column.notNull())
    .execute();

  await db.schema
    .createTable('test_receiver_writes')
    .addColumn('notice_action_id', 'text', (column) => column.notNull())
    .execute();
}
