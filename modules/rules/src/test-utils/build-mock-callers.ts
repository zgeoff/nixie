import type { Callers } from '../types.ts';

// Aster, an active agent, Tern, a retired one, and a command typed on the host.
export function buildMockCallers(overrides: Partial<Callers> = {}): Callers {
  return {
    agents: [
      { id: 'agn_4t9q', agentID: 'a-1', actorID: 'actor-1', name: 'Aster', state: 'active' },
      { id: 'agn_7h2m', agentID: 'a-2', actorID: 'actor-2', name: 'Tern', state: 'retired' },
    ],
    system: [{ name: 'host', actorID: 'actor-host', words: 'a command typed here' }],
    workerIDs: new Set(['system/mail']),
    ...overrides,
  };
}
