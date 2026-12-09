import type { Log } from '@heynixie/log/records';
import type { ProposalContext } from '@heynixie/proposals';
import type { Kysely } from 'kysely';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';

// The proposal context of a write in the caller's transaction, with the records naming the
// definitions in force as the transaction reads them.
export async function readTaskRulesContext(
  db: Kysely<unknown>,
  log: Log,
): Promise<ProposalContext> {
  const inForce = await readDefinitionsInForce(db);

  if (inForce === null) {
    throw new Error('no definitions are in force yet');
  }

  return {
    log,
    clock: log.writer.clock,
    definitions: () => ({
      snapshotHash: inForce.snapshotHash,
      personaVersion: inForce.personaVersion,
    }),
  };
}
