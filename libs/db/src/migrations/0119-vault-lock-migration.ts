import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// The single row of vault_lock holds the vault salt, then the lock public key and the key store ID
// of the recovery copy once a first setup stores them. vault_lock_copies names the key store row of
// each passkey's copy, and a vault entry names that of its entry key.
export const vaultLockMigration: Migration = {
  name: 'create the tables of the vault lock key pair and its copies',
  up: async (tx) => {
    await sql`create table if not exists vault_lock (
      id integer primary key check (id = 1),
      salt blob not null,
      public_key blob,
      recovery_key_id text
    ) strict`.execute(tx);

    await sql`create table if not exists vault_lock_copies (
      credential_id text primary key,
      key_id text not null unique
    ) strict`.execute(tx);

    const present = await readQueryRows(
      sql`select name from pragma_table_info('vault_entries')`,
      tx,
      z.object({ name: z.string() }),
    );

    if (!present.some((column) => column.name === 'entry_key_id')) {
      await sql`alter table vault_entries add column entry_key_id text`.execute(tx);
    }
  },
};
