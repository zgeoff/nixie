import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// The places table already holds each known contact, since the places fold reads the contact
// records. The migration stops when a contact has no place, because dropping its table would lose
// it.
export const dropKnownContactsMigration: Migration = {
  name: 'drop the table of known contacts, which the places directory holds',
  up: async (tx) => {
    const missing = await readQueryRows(
      sql`select contact_id from known_contacts
        where contact_id not in (select place_id from places)
        order by contact_id
        limit 1`,
      tx,
      z.object({ contact_id: z.string() }),
    );

    const [contact] = missing;

    if (contact !== undefined) {
      throw new Error(
        `the known contact ${contact.contact_id} has no place, so the migration stops before it drops the contacts`,
      );
    }

    await sql`delete from projection_changes where projection = 'known_contacts'`.execute(tx);
    await sql`drop table known_contacts`.execute(tx);
  },
};
