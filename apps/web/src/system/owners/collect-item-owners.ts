import type { ThreadAgent } from '../modules/types.ts';
import type { ItemOwners } from './types.ts';

// A retired agent keeps what it made, so it stays among the owners, marked.
export function collectItemOwners(agents: readonly ThreadAgent[]): ItemOwners {
  return {
    isShown: agents.length > 1,
    options: agents.map((agent) => ({
      agentID: agent.agentID,
      label: `${agent.name ?? 'Unnamed agent'}${agent.state === 'retired' ? ' (Retired)' : ''}`,
    })),
  };
}
