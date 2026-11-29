import { sql } from 'kysely';
import type { Migration } from '../types';

export const taskWaitsMigration: Migration = {
  name: 'create the open waits of a task on a proposal',
  up: async (tx) => {
    await sql`create table if not exists task_waits (
      wait_id text primary key,
      task_id text not null,
      proposal_id text not null,
      wait_state text not null check (wait_state in ('open', 'answered', 'released')),
      opened_sequence integer not null references records (sequence),
      woke_sequence integer references records (sequence),
      unique (task_id, proposal_id)
    ) strict`.execute(tx);

    await sql`create index if not exists task_waits_open
      on task_waits (task_id) where wait_state = 'open'`.execute(tx);

    await sql`create index if not exists task_waits_proposal
      on task_waits (proposal_id)`.execute(tx);
  },
};
