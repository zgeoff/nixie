import { versioned } from '@heynixie/versions';
import { agentBodySchema } from '../schema/agent-body-schema.ts';
import type { AgentsTables } from './types.ts';

// Each agent as one versioned item. A retirement is final, and nothing is undone.
export function createAgentVersions() {
  return versioned<AgentsTables>()({
    owner: 'agents',
    type: 'agent',
    body: agentBodySchema,
    undo: false,
  });
}

export type AgentVersions = ReturnType<typeof createAgentVersions>;
