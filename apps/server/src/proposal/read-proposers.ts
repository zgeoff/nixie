import { readLeftProposalIDs } from '@heynixie/proposals';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';

const taskRowSchema = z.object({ task_id: z.string() });

export interface Proposers {
  // the proposals the caller took its stake back from
  readonly leftProposalIDs: ReadonlySet<string>;

  // the tasks the caller started itself, open or closed
  readonly startedTaskIDs: ReadonlySet<string>;
}

// The proposals the caller took its stake back from, and the tasks it started, so a list and a
// withdrawal answer for the caller's own stake only.
export async function readProposers(db: Kysely<unknown>, caller: string): Promise<Proposers> {
  const tasks = await sql`select task_id from tasks where started_by = ${caller}`.execute(db);

  const startedTaskIDs = new Set(tasks.rows.map((row) => taskRowSchema.parse(row).task_id));

  return {
    startedTaskIDs,
    leftProposalIDs: await readLeftProposalIDs(db, [caller]),
  };
}
