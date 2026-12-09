import type { Kysely } from 'kysely';
import type { TasksContext } from '../types';
import { readDefinitionRunFacts } from './read-definition-run-facts';

// Whether the newest task run of a definition's task ran under an authority that the job's yes no
// longer covers, so a restart or a raise would carry on past what the owner approved. A task that
// is no definition's, or a context that cannot tell, counts as not moved.
export async function probeRunAuthorityMoved(
  db: Kysely<unknown>,
  context: Pick<TasksContext, 'probeAuthorityMoved'>,
  taskID: string,
): Promise<boolean> {
  const probe = context.probeAuthorityMoved;

  if (probe === undefined) {
    return false;
  }

  const read = await readDefinitionRunFacts(db, taskID);

  const hash = read?.runs.at(-1)?.opened.definitionHash ?? null;

  if (read === null || hash === null) {
    return false;
  }

  return probe(db, read.definitionID, hash);
}
