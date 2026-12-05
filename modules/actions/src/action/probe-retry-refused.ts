import type { Log } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { actionSettlers } from './action-settlers';
import { readSettledAttempt } from './read-settled-attempt';

// Whether a feature's settler refuses a retry of the action, because its last attempt may already
// have reached the provider
export async function probeRetryRefused(
  log: Log,
  db: Kysely<unknown>,
  actionID: string,
): Promise<boolean> {
  const attempt = await readSettledAttempt(db, actionID);

  if (attempt === null) {
    return false;
  }

  for (const settler of actionSettlers.list()) {
    const isRefused = await settler.probeRetryRefused(log, db, attempt);

    if (isRefused) {
      return true;
    }
  }

  return false;
}
