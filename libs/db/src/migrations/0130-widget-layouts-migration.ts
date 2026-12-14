import { sql } from 'kysely';
import type { Migration } from '../types';

export const widgetLayoutsMigration: Migration = {
  name: 'clear region contents and saved layouts before placing widgets',
  up: async (tx) => {
    await sql`delete from device_regions`.execute(tx);
    await sql`delete from device_saved_layouts`.execute(tx);
  },
};
