import { defineFeature } from '@heynixie/kernel';
import type { Policy } from '@heynixie/kernel';
import { buildClone } from './operations/build-clone.ts';
import { buildCreate } from './operations/build-create.ts';
import { buildEdit } from './operations/build-edit.ts';
import { buildList } from './operations/build-list.ts';
import { buildRead } from './operations/build-read.ts';
import { buildRetire } from './operations/build-retire.ts';
import type { AgentsParts } from './operations/types.ts';
import { pickCreationRuling } from './policy/pick-creation-ruling.ts';
import { readAccessRefusal } from './policy/read-access-refusal.ts';
import { readCeilingCallers } from './policy/read-ceiling-callers.ts';
import type { CeilingCaller } from './policy/read-ceiling-callers.ts';
import { createAgentDirectory } from './state/create-agent-directory.ts';
import { createAgentVersions } from './state/create-agent-versions.ts';
import { IDENTITY_MIGRATION } from './state/identity-migration.ts';
import { identityProjection } from './state/identity-projection.ts';
import { readAgent } from './state/read-agent.ts';
import type { AgentsTables } from './state/types.ts';
import { writeOriginal } from './state/write-original.ts';
import type { AgentDirectory, AgentRead, AgentsOptions, OriginalRegistration } from './types.ts';

// The user's agents: who each one is, how it works and what it may be given. Registering one grants
// nothing: the host still issues each capability. One per host.
export function agents(options: AgentsOptions) {
  const versions = createAgentVersions();
  const held = createAgentDirectory();
  const parts: AgentsParts = { versions, options };

  const kit = defineFeature<AgentsTables>()({
    name: 'agents',

    // A retired agent stays on what it did, so the user's forget can't take its identity.
    subjects: { agent: { shortIDPrefix: 'agn', forget: 'never' } },
    migrations: [...versions.migrations, IDENTITY_MIGRATION],
  });

  const feature = kit.feature({
    about: 'list the agents, and ask for a new one.',
    operations: {
      'agents.list': kit.operation(buildList(parts)),
      'agents.read': kit.operation(buildRead(parts)),
      'agents.create': kit.operation(buildCreate(parts)),
      'agents.clone': kit.operation(buildClone(parts)),
      'agents.edit': kit.operation(buildEdit(parts)),
      'agents.retire': kit.operation(buildRetire(parts)),
    },
    projections: [versions.projection, kit.projection(identityProjection)],
    inMemory: [held.projection],
  });

  const directory: AgentDirectory = {
    findActor: held.findActor,
    listActors: held.listActors,
  };

  return {
    feature,

    // The actors of the registered agents, for the host's actor listing and capabilities.
    directory,

    // Refuses an agent what its profile doesn't give it, in front of the distribution's policy. It
    // reads the profile as committed now, so a change or a retirement holds from the next action.
    // A request for a new agent by anyone but the user asks, whatever that policy allows.
    guardPolicy: (policy: Policy): Policy =>
      kit.policy(async (input, tx) => {
        const refusal = await readAccessRefusal(tx, parts, input);

        if (refusal !== null) {
          return { kind: 'deny', reason: { text: refusal, credits: [] } };
        }

        const ruling = await policy(tx.wired, input);

        return pickCreationRuling(input, ruling, options);
      }),

    // For the rules: the callers whose limits an agent's action is held to as well.
    readCallers: kit.readPort((tx, asked: CeilingCaller) => readCeilingCallers(tx, parts, asked)),

    // Records the original agent under the installed assistant, once. Call it at each start.
    registerOriginal: kit.port((tx): Promise<OriginalRegistration> =>
      writeOriginal(tx, { versions, originalActor: options.originalActor }),
    ),

    // One agent as committed now, read in the caller's transaction, so the host resolves who may
    // act in the transaction that starts a step.
    readAgent: kit.readPort(async (tx, agentID: string): Promise<AgentRead> => {
      const stored = await readAgent(tx, parts, { kind: 'agent', agentID });

      return stored?.read ?? { kind: 'missing' };
    }),

    // The same, by the actor that an action carries.
    readByActor: kit.readPort(async (tx, actorID: string): Promise<AgentRead> => {
      const stored = await readAgent(tx, parts, { kind: 'actor', actorID });

      return stored?.read ?? { kind: 'missing' };
    }),
  };
}
