import type { Kysely } from 'kysely';
import type { TasksTables } from '../types';
import { readDefinitionRunFacts } from './read-definition-run-facts';

// The version hashes that a task run of the definition's task may still run under: the one its open
// task run pins, and the one each unread fire pins. A definition with no task pins none.
export async function readDefinitionPinnedHashes(
  db: Kysely<unknown>,
  definitionID: string,
): Promise<readonly string[]> {
  const task = await db
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select('task_id')
    .where('definition_id', '=', definitionID)
    .executeTakeFirst();

  if (task === undefined) {
    return [];
  }

  const read = await readDefinitionRunFacts(db, task.task_id);

  if (read === null) {
    return [];
  }

  const open = read.runs.find((run) => run.ended === null)?.opened.definitionHash ?? null;

  return [
    ...new Set([
      ...(open === null ? [] : [open]),
      ...read.facts.fires.map((fire) => fire.definitionHash),
    ]),
  ];
}
