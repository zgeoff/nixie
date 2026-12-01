import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import type { Migration } from '../types';

// The Drive picker's two public values, which nixie no longer reads or writes. The release before
// reads them with each OAuth client, so the oldest reader rises with this migration.
export const dropDrivePickerMigration: Migration = {
  name: 'drop the Drive picker settings of the OAuth clients',
  up: async (tx) => {
    await dropColumn(tx, 'picker_key');
    await dropColumn(tx, 'project_number');
  },
};

async function dropColumn(tx: Transaction<unknown>, column: string): Promise<void> {
  const columns = await sql`
    select name from pragma_table_info('oauth_clients') where name = ${column}`.execute(tx);

  if (columns.rows.length > 0) {
    await sql`alter table oauth_clients drop column ${sql.id(column)}`.execute(tx);
  }
}
