import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { EDITED_KIND, RESTORED_KIND, WRITTEN_KIND } from '../constants.ts';
import { identityClearSchema, replacedLifetimeSchema } from '../schema/identity-clear-schema.ts';
import type { AgentsTables } from './types.ts';

// Reads only the envelope, so a rebuild over erased words keeps every actor's agent.
export const identityProjection: Projection<AgentsTables> = {
  name: 'agent-identities',
  version: 3,
  kinds: [WRITTEN_KIND, EDITED_KIND, RESTORED_KIND],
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

type Envelope = Pick<EventEnvelope, 'kind' | 'clear' | 'seq' | 'subject'>;

// A rebuild meets an erased event only as a forget, so both paths write the same.
function writeIdentity(db: Transaction<AgentsTables>, event: Envelope): Promise<void> {
  return match(event.kind)
    .with(EDITED_KIND, RESTORED_KIND, () => writeLifetime(db, event))
    .otherwise(() => writeRegistered(db, event));
}

// A forget meets old events again, so only a newer one replaces the lifetime.
async function writeLifetime(db: Transaction<AgentsTables>, event: Envelope): Promise<void> {
  const clear = parseStored(event.kind, replacedLifetimeSchema, event.clear);

  if (clear.lifetimeID === undefined) {
    return;
  }

  await db
    .updateTable('agents_identities')
    .set({ lifetime_id: clear.lifetimeID, lifetime_seq: event.seq })
    .where('agent_id', '=', event.subject.id)
    .where('lifetime_seq', '<', event.seq)
    .execute();
}

async function writeRegistered(db: Transaction<AgentsTables>, event: Envelope): Promise<void> {
  const clear = parseStored(event.kind, identityClearSchema, event.clear);

  await db
    .insertInto('agents_identities')
    .values({
      agent_id: event.subject.id,
      actor_id: clear.actorID,
      is_original: clear.isOriginal ? 1 : 0,
      created_seq: event.seq,
      lifetime_id: clear.lifetimeID,
      lifetime_seq: event.seq,
    })
    .onConflict((conflict) => conflict.column('agent_id').doNothing())
    .execute();
}
