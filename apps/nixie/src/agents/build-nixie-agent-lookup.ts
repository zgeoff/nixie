import type { AgentDirectory, AgentProfile, DirectoryAgent } from '@heynixie/agents';
import type { Actor, WiredReadPort } from '@heynixie/kernel';
import type { AgentLookup, Reach } from '@heynixie/versions';
import invariant from 'tiny-invariant';

type MemorySetting =
  | { readonly kind: 'active'; readonly profile: Pick<AgentProfile, 'sharedMemory'> }
  | { readonly kind: 'retired' | 'forgotten' | 'held' | 'missing' };

interface Registry {
  readonly directory: Pick<AgentDirectory, 'listAgents'>;
  readonly readByActor: WiredReadPort<[actorID: string], MemorySetting>;
}

interface AgentLookupNeeds {
  // whether an actor acts for the user, who reaches everything
  readonly isUser: (actor: Pick<Actor, 'id'>) => boolean;
  readonly originalActorID: string;

  // read when asked, because the registry is built after the features
  readonly readRegistry: () => Registry;
}

export interface NixieAgentLookup extends AgentLookup {
  // whether an actor may read memory at all
  readonly readHasMemory: WiredReadPort<[actor: Pick<Actor, 'id'>], boolean>;

  // an agent's name, or null for an ID that names no agent
  readonly readAgentName: WiredReadPort<[agentID: string], string | null>;
}

// Whose each item is, and what each caller reaches, from the registered agents. A retired or
// forgotten agent keeps what it made. What no agent made belongs to the original agent.
export function buildNixieAgentLookup(needs: AgentLookupNeeds): NixieAgentLookup {
  const listAgents = () => needs.readRegistry().directory.listAgents();

  return {
    readReach: (_wired, actor) => {
      const reach = needs.isUser(actor)
        ? { kind: 'every' as const }
        : pickReach(listAgents(), needs.originalActorID, actor.id);

      return Promise.resolve(reach);
    },
    readAgentID: (_wired, makerActorID) => {
      const agents = listAgents();

      const maker =
        agents.find((agent) => agent.actorID === makerActorID) ??
        agents.find((agent) => agent.actorID === needs.originalActorID);

      invariant(maker !== undefined, 'the original agent is registered');

      return Promise.resolve(maker.agentID);
    },
    readAgentName: (_wired, agentID) => {
      const named = listAgents().find((agent) => agent.agentID === agentID);

      return Promise.resolve(named?.name ?? null);
    },
    readHasMemory: async (wired, actor) => {
      if (needs.isUser(actor)) {
        return true;
      }

      const agent = await needs.readRegistry().readByActor(wired, actor.id);

      return agent.kind === 'active' && agent.profile.sharedMemory;
    },
  };
}

function pickReach(
  agents: readonly DirectoryAgent[],
  originalActorID: string,
  actorID: string,
): Reach | null {
  const asking = agents.find((agent) => agent.actorID === actorID);

  if (asking === undefined) {
    return null;
  }

  const makers =
    actorID === originalActorID
      ? {
          except: agents
            .filter((agent) => agent.actorID !== originalActorID)
            .map((agent) => agent.actorID),
        }
      : { only: actorID };

  return { kind: 'agent', agentID: asking.agentID, makers };
}
