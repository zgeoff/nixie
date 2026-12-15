import { sql } from 'kysely';
import type { Migration } from '../types';

export const widgetsMigration: Migration = {
  name: 'keep widget publications, instances and project copies',
  up: async (tx) => {
    await sql`create table if not exists device_widgets (
      widget_id text primary key references projects (project_id),
      draft text not null references project_revisions (revision),
      published text references project_revisions (revision),
      name blob not null,
      bundle blob,
      call_sequence integer,
      retired integer not null check (retired in (0,1))
    ) strict`.execute(tx);

    await sql`create table if not exists widget_instances (
      instance_id text primary key,
      widget_id text not null references device_widgets (widget_id) on delete cascade,
      state blob not null,
      retired integer not null check (retired in (0,1))
    ) strict`.execute(tx);

    await sql`create index if not exists widget_placements on widget_instances (widget_id,retired)`.execute(
      tx,
    );

    await sql`create table if not exists project_copies (
      project_id text not null references projects (project_id) on delete cascade,
      sequence integer not null references records (sequence),
      primary key (project_id, sequence)
    ) strict`.execute(tx);

    await sql`delete from device_regions`.execute(tx);
    await sql`delete from device_saved_layouts`.execute(tx);
  },
};
