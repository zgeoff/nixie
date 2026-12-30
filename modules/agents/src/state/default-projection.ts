import type { Projection } from '@heynixie/kernel';
import { DEFAULT_CHOSEN_KIND } from '../constants.ts';
import type { AgentsTables } from './types.ts';

export const defaultProjection: Projection<AgentsTables> = {
  name: 'agent-default',
  version: 1,
  kinds: [DEFAULT_CHOSEN_KIND],
  reset: async (db) => {
    await db.deleteFrom('agents_default').execute();
  },
  forget: () => Promise.resolve(),
  apply: async (db, event) => {
    await db
      .insertInto('agents_default')
      .values({ slot: 1, agent_id: event.subject.id })
      .onConflict((conflict) => conflict.column('slot').doUpdateSet({ agent_id: event.subject.id }))
      .execute();
  },
};
