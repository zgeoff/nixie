import { agents } from '@heynixie/agents';
import type { Feature } from '@heynixie/kernel';
import type { pickTaskTools } from '@heynixie/tasks';
import { AGENT_KEPT_OPERATIONS } from '../start/constants.ts';
import type { Actors } from '../start/types.ts';

interface NixieAgentsNeeds {
  readonly ownerName: string;

  // The tools a task may be given now, which are the most an agent may be given.
  readonly listTools: () => ReturnType<typeof pickTaskTools>;

  // The feature whose operations reach the shared memory.
  readonly memory: Pick<Feature, 'operations'>;

  // How many days the question about an action waits.
  readonly lapseDays: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// The registry of agents over the installation's actors.
export function buildNixieAgents(
  actors: Actors,
  needs: NixieAgentsNeeds,
): ReturnType<typeof agents> {
  return agents({
    isOwner: (actor) => actor.id === actors.owner.id,
    ownerName: needs.ownerName,
    originalActor: actors.assistant,
    installedActors: Object.values(actors),
    listPermitted: () =>
      needs.listTools().map((tool) => ({
        operation: tool.operation,
        toolName: tool.name,
        covers: tool.covers ?? [],
      })),
    keptOperations: AGENT_KEPT_OPERATIONS,
    memoryOperations: Object.keys(needs.memory.operations),
    creationQuestionLimitMs: needs.lapseDays * DAY_MS,
  });
}
