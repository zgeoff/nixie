import type { Kysely } from 'kysely';
import { readAuthorityHash } from './read-authority-hash';
import { readTaskRulesAnswers } from './read-task-rules-answers';

// Whether the job's newest yes to its rule changes covers another authority than the version a run
// pinned. A job with no such yes, such as one from the repo, never counts as moved.
export async function probeTaskAuthorityMoved(
  db: Kysely<unknown>,
  definitionID: string,
  definitionHash: string,
): Promise<boolean> {
  const answers = await readTaskRulesAnswers(db, definitionID);

  const newest = answers.at(-1);

  if (newest === undefined) {
    return false;
  }

  const pinned = await readAuthorityHash(db, definitionHash);

  return pinned !== newest.authorityHash;
}
