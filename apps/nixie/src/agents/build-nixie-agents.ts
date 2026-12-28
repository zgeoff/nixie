import type { AgentSurface } from '@heynixie/agent';
import { agents } from '@heynixie/agents';
import type { Actor, Feature, WiredReadPort } from '@heynixie/kernel';
import {
  AGENT_KEPT_ACCESS,
  AGENT_KEPT_OPERATIONS,
  AGENT_WITHHELD_OPERATIONS,
  CONVERSATION_FEATURE,
  NIXIE_TRIGGERS,
} from '../start/constants.ts';
import type { Actors } from '../start/types.ts';
import { pickAssistantTools } from './pick-assistant-tools.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

interface NixieAgentsNeeds {
  readonly ownerName: string;

  // What each caller reaches and what is installed, read when the registry asks.
  readonly reach: {
    readonly forKind: (kind: string) => readonly string[];
    readonly listFeatures: () => readonly Feature[];
  };
  readonly surfaces: readonly Pick<AgentSurface, 'operations'>[];
  readonly collectOperations: (features: readonly Feature[]) => Feature['operations'];

  // The feature whose operations reach the shared memory.
  readonly memory: Pick<Feature, 'operations'>;

  // How many days the question about an action waits.
  readonly lapseDays: number;

  // The words of each rule that holds an actor back by naming it.
  readonly readLimitsNaming: WiredReadPort<[actor: Pick<Actor, 'id' | 'label'>], readonly string[]>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// The registry of agents over the installation's actors.
export function buildNixieAgents(
  actors: Actors,
  needs: NixieAgentsNeeds,
): ReturnType<typeof agents> {
  const registry = agents({
    isOwner: (actor) => actor.id === actors.owner.id,
    ownerName: needs.ownerName,
    originalActor: actors.assistant,
    installedActors: Object.values(actors),

    // The tools the assistant has now, without those withheld, are the most an agent may be given.
    listPermitted: () => {
      const features = needs.reach.listFeatures();

      const tools = pickAssistantTools({
        column: needs.reach.forKind(CONVERSATION_FEATURE),
        triggers: NIXIE_TRIGGERS,
        operations: needs.collectOperations(features),
        features,
        surfaces: needs.surfaces,
      });

      return tools.filter((tool) => !AGENT_WITHHELD_OPERATIONS.includes(tool.operation));
    },
    keptOperations: AGENT_KEPT_OPERATIONS,
    keptAccess: AGENT_KEPT_ACCESS,
    memoryOperations: Object.keys(needs.memory.operations),

    // The rules that bind the assistant bind each added agent too, so its card shows them.
    readInheritedRules: needs.readLimitsNaming,

    // In nixie a new agent always needs your yes, a rule of yours included.
    creationApproval: { questionLimitMs: needs.lapseDays * DAY_MS },
  });

  // With the agents feature left out there is no agent to find, so no thread of the conversation runs.
  return {
    ...registry,
    readAgent: (wired, agentID) =>
      readAgentsInstalled(wired)
        ? registry.readAgent(wired, agentID)
        : Promise.resolve({ kind: 'missing' }),
    readByActor: (wired, actorID) =>
      readAgentsInstalled(wired)
        ? registry.readByActor(wired, actorID)
        : Promise.resolve({ kind: 'missing' }),
  };
}
