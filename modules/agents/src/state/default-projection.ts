import type { Projection } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { DEFAULT_CHOSEN_KIND, WRITTEN_KIND } from '../constants.ts';
import { identityClearSchema } from '../schema/identity-clear-schema.ts';
import type { AgentsTables } from './types.ts';

export const defaultProjection: Projection<AgentsTables> = {
  name: 'agent-default',
  version: 2,
  kinds: [WRITTEN_KIND, DEFAULT_CHOSEN_KIND],
  reset: async (db) => {
    await db.deleteFrom('agents_default').execute();
  },
  forget: () => Promise.resolve(),
  apply: async (db, event) => {
    if (event.kind === WRITTEN_KIND) {
      const identity = parseStored(event.kind, identityClearSchema, event.clear);

      if (identity.actorSource === 'installation') {
        await db
          .insertInto('agents_default')
          .values({ slot: 1, agent_id: event.subject.id })
          .onConflict((conflict) => conflict.column('slot').doNothing())
          .execute();
      }

      return;
    }

    await db
      .insertInto('agents_default')
      .values({ slot: 1, agent_id: event.subject.id })
      .onConflict((conflict) => conflict.column('slot').doUpdateSet({ agent_id: event.subject.id }))
      .execute();
  },
};
