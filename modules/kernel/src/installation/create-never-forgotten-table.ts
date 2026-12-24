import type { Kysely } from 'kysely';

// The subject types that only their own feature can end, kept for a start that leaves that feature out.
export async function createNeverForgottenTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_never_forgotten')
    .addColumn('subject_type', 'text', (column) => column.primaryKey())
    .execute();
}
