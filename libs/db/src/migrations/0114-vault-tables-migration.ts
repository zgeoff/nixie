import { sql } from 'kysely';
import type { Migration } from '../types';

// The vault's tables. The groups and the entries are projections of the vault records, and hold no
// label and no secret: the sealed values sit in the key store, under the key IDs that the entries
// name. The key marks list the keys that a write made or will remove, for a start to clear.
export const vaultTablesMigration: Migration = {
  name: 'create the tables of the vault: its groups, its entries and its key marks',
  up: async (tx) => {
    await sql`create table if not exists vault_groups (
      group_id text primary key,
      short_id text not null unique,
      name text not null unique,
      is_default integer not null,
      updated_sequence integer not null
    ) strict`.execute(tx);

    await sql`create table if not exists vault_entries (
      entry_id text primary key,
      account text not null unique,
      kind text not null,
      group_id text not null,
      is_locked integer not null,
      is_assistant_owned integer not null,
      origins text not null,
      place_id text,
      username text,
      label_key_id text not null,
      secret_key_id text not null,
      version integer not null,
      state text not null,
      removal_counter integer not null,
      updated_sequence integer not null
    ) strict`.execute(tx);

    await sql`create index if not exists vault_entries_by_group
      on vault_entries (group_id)`.execute(tx);

    await sql`create table if not exists vault_key_marks (
      key_id text primary key,
      marked_at integer not null
    ) strict`.execute(tx);
  },
};
