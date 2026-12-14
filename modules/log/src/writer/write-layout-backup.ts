import { join } from 'node:path';
import type { BuildSchema } from '@heynixie/db/database';
import { widgetLayoutsMigration } from '@heynixie/db/migration';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeDataBackup } from '../record/write-data-backup';
import { localDataStorage } from './local-data-storage';

export async function writeLayoutBackup(
  db: Kysely<unknown>,
  dataDir: string,
  schema: BuildSchema,
  from: number,
): Promise<void> {
  if (!schema.migrations.slice(from).includes(widgetLayoutsMigration)) {
    return;
  }

  const tables = await sql`select name from sqlite_master where type = 'table'
    and name in ('device_regions','device_saved_layouts')`.execute(db);

  const names = z
    .array(z.object({ name: z.enum(['device_regions', 'device_saved_layouts']) }))
    .parse(tables.rows);

  for (const table of names) {
    const existing = await sql`select 1 from ${sql.table(table.name)} limit 1`.execute(db);

    if (existing.rows.length === 0) {
      continue;
    }

    const directory = join(dataDir, `before-widgets-${crypto.randomUUID()}`);

    const result = await writeDataBackup({
      storage: localDataStorage,
      dataDir,
      directory,
      onCopied: () => {},
    });

    if ('refused' in result) {
      throw new Error('Finish the restore before upgrading device layouts.');
    }

    return;
  }
}
