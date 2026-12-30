import type { CallerSource } from '../callers/read-callers.ts';

// The test host's assistant, registered as the agent Aster, and one caller that is no agent. The
// agent's ID differs from its actor's, as it does in nixie.
export function buildMockCallerSource(overrides: Partial<CallerSource> = {}): CallerSource {
  return {
    listAgents: () =>
      Promise.resolve([
        {
          subject: { type: 'desk.agent', id: 'agent-aster' },
          actorID: 'assistant',
          name: 'Aster',
          state: 'active' as const,
        },
      ]),
    system: [{ name: 'host', actorID: 'host', words: "a command typed on nixie's own machine" }],
    ...overrides,
  };
}
