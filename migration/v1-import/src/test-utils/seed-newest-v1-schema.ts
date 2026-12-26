import { Database } from 'bun:sqlite';
import { supportedSchemaVersion } from '../source/collect-source-refusals.ts';

// Brings a store that v1 wrote at schema version 132 to the newest version, as v1's own migration
// does. That migration purges the conversation.surroundings records and changes no table, so a
// store that holds none changes in the number alone.
export function seedNewestV1Schema(dataPath: string): void {
  const db = new Database(dataPath, { readwrite: true, strict: true });

  const purged = db
    .query("select count(*) as count from records where kind = 'conversation.surroundings'")
    .get();

  if (!Bun.deepEquals(purged, { count: 0 })) {
    db.close(true);
    throw new Error('the store holds records that the newest v1 migration purges');
  }

  db.run('update schema_version set version = ?', [supportedSchemaVersion]);
  db.close(true);
}

if (import.meta.main) {
  const [dataPath = ''] = process.argv.slice(2);

  seedNewestV1Schema(dataPath);
}
