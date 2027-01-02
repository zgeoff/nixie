import type { AgentDirectory } from '@heynixie/agents';
import type { Actor, WiredReadPort } from '@heynixie/kernel';
import type { AgentLookup } from '@heynixie/versions';

interface Registry {
  readonly directory: Pick<AgentDirectory, 'listAgents'>;
}

interface AgentLookupNeeds {
  // whether an actor acts for the user, who reaches everything
  readonly isUser: (actor: Pick<Actor, 'id'>) => boolean;

  // read when asked, because the registry is built after the features
  readonly readRegistry: () => Registry;
}

export interface NixieAgentLookup extends AgentLookup {
  // an agent's name, or null for an ID that names no agent
  readonly readAgentName: WiredReadPort<[agentID: string], string | null>;
}

// Whose each item is, and what each caller reaches, from the registered agents. A retired or
// forgotten agent keeps what it made.
export function buildNixieAgentLookup(needs: AgentLookupNeeds): NixieAgentLookup {
  const listAgents = () => needs.readRegistry().directory.listAgents();

  return {
    readReach: (_wired, actor) => {
      if (needs.isUser(actor)) {
        return Promise.resolve({ kind: 'every' });
      }

      const agent = listAgents().find((entry) => entry.actorID === actor.id);
      const reach = agent === undefined ? null : { kind: 'agent' as const, agentID: agent.agentID };

      return Promise.resolve(reach);
    },
    readAgentID: (_wired, maker) =>
      Promise.resolve(listAgents().find((agent) => agent.actorID === maker)?.agentID ?? null),
    readAgentName: (_wired, agentID) => {
      const named = listAgents().find((agent) => agent.agentID === agentID);

      return Promise.resolve(named?.name ?? null);
    },
  };
}
