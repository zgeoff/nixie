import { sql } from 'kysely';
import type { Migration } from '../types';

export const projectsMigration: Migration = {
  name: 'keep sealed files and project revisions',
  up: async (tx) => {
    await sql`create table if not exists projects (
      project_id text primary key,
      scope text not null,
      key_id text unique not null,
      head text not null,
      state text not null check (state in ('active', 'erasing'))
    ) strict`.execute(tx);

    await sql`create table if not exists project_revisions (
      revision text primary key,
      project_id text not null references projects (project_id) on delete cascade,
      operation text unique not null,
      sequence integer not null references records (sequence),
      manifest blob not null
    ) strict`.execute(tx);

    await sql`create index if not exists project_history on project_revisions (project_id, sequence)`.execute(
      tx,
    );

    await sql`create table if not exists project_pins (
      project_id text not null references projects (project_id),
      reference text not null,
      revision text not null references project_revisions (revision),
      primary key (project_id, reference)
    ) strict`.execute(tx);

    await sql`create table if not exists project_versions (
      blob_id text primary key,
      project_id text not null references projects (project_id) on delete cascade,
      digest text not null,
      size integer not null check (size >= 0),
      unique (project_id, digest)
    ) strict`.execute(tx);

    await sql`create index if not exists project_sizes on project_versions (project_id, size)`.execute(
      tx,
    );

    await sql`create table if not exists project_pending (
      stage_id text primary key,
      key_id text,
      blob_ids text not null
    ) strict`.execute(tx);

    await sql`create table if not exists project_blobs (
      blob_id text primary key,
      sealed blob not null
    ) strict`.execute(tx);
  },
};
