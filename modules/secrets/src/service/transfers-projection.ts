import { parseStored } from '@heynixie/kernel';
import type { Migration, Projection } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServiceTables } from './sites-projection.ts';

export const TRANSFERRED = 'secrets.transferred';
const transfer = z.object({ ref: z.string(), from: z.string(), to: z.string() });

export const TRANSFERS_MIGRATION: Migration = {
  name: 'transfer-keys',
  up: async (db) => {
    await db.schema
      .createTable('secrets_transfers')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .addColumn('holder', 'text', (column) => column.notNull())
      .execute();
  },
};

export const TRANSFERS_PROJECTION: Projection<ServiceTables> = {
  name: 'transfers',
  version: 1,
  kinds: [TRANSFERRED],
  reset: async (db) => {
    await db.deleteFrom('secrets_transfers').execute();
  },
  apply: async (db, event) => {
    const move = parseStored(event.kind, transfer, event.clear);

    await db.insertInto('secrets_transfers').values({ ref: move.ref, holder: move.to }).execute();
  },
  forget: () => Promise.resolve(),
};
