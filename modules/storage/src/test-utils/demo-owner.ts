import type { Transaction } from 'kysely';
import { buildOwner } from '../build-owner.ts';

export interface DemoTables {
  readonly demo_items: { readonly id: string; readonly label: string | null };
  readonly demo_blobs: { readonly id: string; readonly body: Uint8Array };
  readonly demo_lists: { readonly id: string };
  readonly demo_entries: { readonly id: string; readonly list_id: string };
  readonly demo_counters: { readonly id: string; readonly total: number };
}

// A synthetic owner the store contract cases write through.
export const demoOwner = buildOwner<DemoTables>('demo', [
  {
    name: 'create-tables',
    up: async (db) => {
      await db.schema
        .createTable('demo_items')
        .addColumn('id', 'text', (column) => column.primaryKey())
        .addColumn('label', 'text')
        .execute();

      await db.schema
        .createTable('demo_blobs')
        .addColumn('id', 'text', (column) => column.primaryKey())
        .addColumn('body', 'blob', (column) => column.notNull())
        .execute();

      await db.schema
        .createTable('demo_lists')
        .addColumn('id', 'text', (column) => column.primaryKey())
        .execute();

      await db.schema
        .createTable('demo_entries')
        .addColumn('id', 'text', (column) => column.primaryKey())
        .addColumn('list_id', 'text', (column) => column.notNull().references('demo_lists.id'))
        .execute();

      await db.schema
        .createTable('demo_counters')
        .addColumn('id', 'text', (column) => column.primaryKey())
        .addColumn('total', 'integer', (column) => column.notNull())
        .execute();
    },
  },
]);

type DemoRow<Table extends keyof DemoTables> = DemoTables[Table];

// The contract cases write the demo tables through these, so each write names its table once.
export function seedItems(
  tables: Transaction<DemoTables>,
  items: DemoRow<'demo_items'> | readonly DemoRow<'demo_items'>[],
) {
  return tables.insertInto('demo_items').values(items).execute();
}

// Writes the counter, or sets its total when it exists.
export function seedCounters(tables: Transaction<DemoTables>, counter: DemoRow<'demo_counters'>) {
  return tables
    .insertInto('demo_counters')
    .values(counter)
    .onConflict((conflict) => conflict.column('id').doUpdateSet({ total: counter.total }))
    .execute();
}

export function seedBlobs(tables: Transaction<DemoTables>, blob: DemoRow<'demo_blobs'>) {
  return tables.insertInto('demo_blobs').values(blob).execute();
}

// Sets the label of every item that has none.
export function seedMissingLabels(tables: Transaction<DemoTables>, label: string) {
  return tables
    .updateTable('demo_items')
    .set({ label })
    .where('label', 'is', null)
    .executeTakeFirst();
}

export function seedEntries(tables: Transaction<DemoTables>, entry: DemoRow<'demo_entries'>) {
  return tables.insertInto('demo_entries').values(entry).execute();
}

// Writes the item with INSERT OR ROLLBACK, so a clash makes SQLite roll the whole transaction back
// on its own.
export function seedItemsOrRollBack(tables: Transaction<DemoTables>, item: DemoRow<'demo_items'>) {
  return tables.insertInto('demo_items').orRollback().values(item).execute();
}

// Deletes every row of a demo table, as an erasure does before a scrub.
export function seedEmptyTable(
  tables: Transaction<DemoTables>,
  table: 'demo_items' | 'demo_blobs',
) {
  return tables.deleteFrom(table).execute();
}
