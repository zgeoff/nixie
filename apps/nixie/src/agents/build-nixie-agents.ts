import type { AgentSurface } from '@heynixie/agent';
import { agents } from '@heynixie/agents';
import type { AgentsOptions } from '@heynixie/agents';
import type { Feature, KernelPorts } from '@heynixie/kernel';
import type { skills } from '@heynixie/skills';
import {
  AGENT_KEPT_ACCESS,
  AGENT_KEPT_OPERATIONS,
  CONVERSATION_FEATURE,
  NIXIE_TRIGGERS,
} from '../start/constants.ts';
import type { Actors } from '../start/types.ts';
import { pickAssistantTools } from './pick-assistant-tools.ts';

interface NixieAgentsNeeds extends Pick<
  AgentsOptions,
  'actors' | 'accounts' | 'onRetire' | 'readRetirementWork'
> {
  readonly pickSkills: ReturnType<typeof skills>['pickNamed'];
  readonly places: {
    readonly parseGrantPlaces: AgentsOptions['parsePlaces'];
    readonly collectWiderPlaces: AgentsOptions['collectWiderPlaces'];
  };

  // What each caller reaches and what is installed, read when the registry asks.
  readonly reach: {
    readonly forKind: (kind: string) => readonly string[];
    readonly listFeatures: () => readonly Feature[];
  };
  readonly surfaces: readonly Pick<AgentSurface, 'operations'>[];
  readonly collectOperations: (features: readonly Feature[]) => Feature['operations'];

  // How many days the question about an action waits.
  readonly lapseDays: number;

  readonly readWaitingQuestions: KernelPorts['readWaitingQuestions'];
  readonly onRetire: NonNullable<AgentsOptions['onRetire']>;
  readonly readCloneTexts: NonNullable<AgentsOptions['readCloneTexts']>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// The registry of agents over the installation's actors.
export function buildNixieAgents(
  actors: Actors,
  needs: NixieAgentsNeeds,
): ReturnType<typeof agents> {
  return agents({
    actors: needs.actors,
    canInspect: (actor) => actor.id === actors.owner.id,
    canGrant: (actor) => actor.id === actors.owner.id || actor.id === actors.host.id,
    reservedNames: Object.values(actors).map((actor) => actor.label),
    accounts: needs.accounts,
    pickSkills: (wired, names) =>
      needs.pickSkills(wired, { actor: actors.owner, cause: [] }, names),
    parsePlaces: needs.places.parseGrantPlaces,
    collectWiderPlaces: needs.places.collectWiderPlaces,

    // The tools the assistant has now are the most an agent may be given.
    listPermitted: () => {
      const features = needs.reach.listFeatures();

      return pickAssistantTools({
        column: needs.reach.forKind(CONVERSATION_FEATURE),
        triggers: NIXIE_TRIGGERS,
        operations: needs.collectOperations(features),
        features,
        surfaces: needs.surfaces,
      });
    },
    keptOperations: AGENT_KEPT_OPERATIONS,
    keptAccess: AGENT_KEPT_ACCESS,
    readWaitingQuestions: needs.readWaitingQuestions,
    onRetire: needs.onRetire,
    ...(needs.readRetirementWork === undefined
      ? {}
      : { readRetirementWork: needs.readRetirementWork }),
    readCloneTexts: needs.readCloneTexts,

    // In nixie a new agent always needs your yes, a rule of yours included.
    creationApproval: { questionLimitMs: needs.lapseDays * DAY_MS },
  });
}
