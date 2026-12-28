import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { WRITTEN_KIND } from '../constants.ts';
import { identityClearSchema } from '../schema/identity-clear-schema.ts';
import type { AgentsTables } from './types.ts';

// Reads only the envelope, so a rebuild over erased words keeps every actor's agent.
export const identityProjection: Projection<AgentsTables> = {
  name: 'agent-identities',
  version: 1,
  kinds: [WRITTEN_KIND],
  reset: async (db) => {
    await db.deleteFrom('agents_identities').execute();
  },
  apply: async (db, event) => {
    await writeIdentity(db, event);
  },
  forget: async (db, envelope) => {
    await writeIdentity(db, envelope);
  },
};

// A rebuild meets an erased registration only as a forget, so both paths write the row.
async function writeIdentity(
  db: Transaction<AgentsTables>,
  event: Pick<EventEnvelope, 'kind' | 'clear' | 'seq' | 'subject'>,
): Promise<void> {
  const clear = parseStored(event.kind, identityClearSchema, event.clear);

  await db
    .insertInto('agents_identities')
    .values({
      agent_id: event.subject.id,
      actor_id: clear.actorID,
      is_original: clear.isOriginal ? 1 : 0,
      created_seq: event.seq,
    })
    .onConflict((conflict) => conflict.column('agent_id').doNothing())
    .execute();
}
