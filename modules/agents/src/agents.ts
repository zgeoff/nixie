import { defineFeature } from '@heynixie/kernel';
import type { Policy, SubjectRef } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { AGENT_SUBJECT_TYPE } from './constants.ts';
import { pickAccountLimits } from './grant/pick-account-limits.ts';
import { upgradeOperations } from './grant/upgrade-operations.ts';
import type { ConvertOperations } from './grant/upgrade-operations.ts';
import { buildChooseDefault } from './operations/build-choose-default.ts';
import { buildClone } from './operations/build-clone.ts';
import { buildCreate } from './operations/build-create.ts';
import { buildEdit } from './operations/build-edit.ts';
import { buildList } from './operations/build-list.ts';
import { buildRetire } from './operations/build-retire.ts';
import { describeAgentRefusal } from './operations/describe-agent-refusal.ts';
import { readNewAgent } from './operations/read-new-agent.ts';
import { toAgentDraft } from './operations/to-agent-draft.ts';
import type { AgentsParts } from './operations/types.ts';
import { writeNewAgent } from './operations/write-new-agent.ts';
import { pickGrantRuling } from './policy/pick-grant-ruling.ts';
import { readAccessRefusal } from './policy/read-access-refusal.ts';
import { createInputSchema } from './schema/constants.ts';
import type { CreateInput } from './schema/constants.ts';
import { createAgentDirectory } from './state/create-agent-directory.ts';
import { createAgentVersions } from './state/create-agent-versions.ts';
import { DEFAULT_MIGRATION } from './state/default-migration.ts';
import { defaultProjection } from './state/default-projection.ts';
import { IDENTITY_MIGRATION } from './state/identity-migration.ts';
import { identityProjection } from './state/identity-projection.ts';
import { MIGRATE_ACTOR_SOURCE } from './state/migrate-actor-source.ts';
import { readAgent } from './state/read-agent.ts';
import { readAgents } from './state/read-agents.ts';
import { readDefault } from './state/read-default.ts';
import type { AgentsTables } from './state/types.ts';
import { writeDefault } from './state/write-default.ts';
import type { AgentDirectory, AgentRead, AgentsOptions } from './types.ts';

// The user's agents: who each one is, how it works and what it may be given. Registering one grants
// nothing: the host still issues each capability. One per host.
export function agents(options: AgentsOptions) {
  const versions = createAgentVersions();
  const held = createAgentDirectory();
  const parts: AgentsParts = { versions, options };

  const kit = defineFeature<AgentsTables>()({
    name: 'agents',

    // A forget also stops the agent's work, so only the feature's own operation forgets one.
    subjects: {
      agent: { shortIDPrefix: 'agn', forget: 'never' },
      lifetime: { shortIDPrefix: 'agl', forget: 'never' },
    },
    migrations: [
      ...versions.migrations,
      IDENTITY_MIGRATION,
      DEFAULT_MIGRATION,
      {
        name: 'drop-original-flag',
        up: (db) => db.schema.alterTable('agents_identities').dropColumn('is_original').execute(),
      },
    ],
    eventMigrations: [MIGRATE_ACTOR_SOURCE],
  });

  const readShortID = kit.policyPort((tx, subject: SubjectRef) => tx.readShortID(subject));

  const feature = kit.feature({
    about: 'list the agents, and ask for a new one.',
    operations: {
      'agents.choose-default': kit.operation(buildChooseDefault(parts)),
      'agents.list': kit.operation(buildList(parts, readShortID)),
      'agents.create': kit.operation(buildCreate(parts)),
      'agents.clone': kit.operation(buildClone(parts)),
      'agents.edit': kit.operation(buildEdit(parts)),
      'agents.retire': kit.operation(buildRetire(parts)),
    },
    projections: [
      versions.projection,
      kit.projection(identityProjection),
      kit.projection(defaultProjection),
    ],
    inMemory: [held.projection],
  });

  const directory: AgentDirectory = {
    findGrant: held.findGrant,
    listAgents: held.listAgents,
  };

  return {
    feature,
    upgradeOperations: kit.port((tx, convert: ConvertOperations) =>
      upgradeOperations(tx, parts, convert),
    ),

    // The actors of the registered agents, for the host's actor listing and capabilities.
    directory,
    writeAgent: kit.port(async (tx, input: CreateInput) => {
      const plan = await readNewAgent(tx, parts, {
        draft: toAgentDraft(createInputSchema.parse(input)),
        action: 'distribution',
      });

      if (plan.kind === 'refused') {
        throw new Error(describeAgentRefusal(plan.refusal));
      }

      const agent = await writeNewAgent(tx, parts, { body: plan.body, clonedFrom: null });

      return { ...agent, registeredSeq: await tx.readHeadSeq() };
    }),
    writeDefault: kit.port(async (tx, agentID: string) => {
      const selected = await writeDefault(tx, parts, agentID);

      invariant(selected, 'the distribution must choose an active agent');
    }),
    readDefault: kit.readPort(readDefault),
    readActiveProfiles: kit.readPort(async (tx) => {
      const stored = await readAgents(tx, parts, { kind: 'all' });

      return stored.flatMap((entry) => (entry.read.kind === 'active' ? [entry.read] : []));
    }),

    // Refuses an agent what its profile doesn't give it, in front of the distribution's policy. It
    // reads the profile as committed now, so a change or a retirement holds from the next action.
    // Whoever approves a new grant must be allowed to give it.
    guardPolicy: (policy: Policy): Policy =>
      kit.policy(async (input, tx) => {
        const refusal = await readAccessRefusal(tx, parts, input);

        if (refusal !== null) {
          return { kind: 'deny', reason: { text: refusal, credits: [] } };
        }

        const ruling = await policy(tx.wired, input);

        return pickGrantRuling(input, ruling, options);
      }),

    // One agent as committed now, read in the caller's transaction, so the host resolves who may
    // act in the transaction that starts a step.
    readAgent: kit.readPort(async (tx, agentID: string): Promise<AgentRead> => {
      const stored = await readAgent(tx, parts, { kind: 'agent', agentID });

      return stored?.read ?? { kind: 'missing' };
    }),

    // The profile's current grant, for the host's transaction that opens a thread step.
    resolveWorker: kit.readPort(async (tx, agentID: string) => {
      const stored = await readAgent(tx, parts, { kind: 'agent', agentID });

      if (stored?.read.kind === 'retired' || stored?.read.kind === 'forgotten') {
        return { kind: 'stopped' } as const;
      }

      if (stored?.read.kind !== 'active') {
        const reason = stored?.read.kind === 'held' ? 'inconsistent-binding' : 'missing-identity';

        return { kind: 'held', reason } as const;
      }

      const identity = stored.read.identity;
      const profile = stored.read.profile;
      const access = stored.read.access;

      const active = {
        kind: 'active',
        subject: { type: AGENT_SUBJECT_TYPE, id: identity.agentID },
        agentID: identity.agentID,
        actorID: identity.actor.id,
        label: identity.actor.label,
        grant: identity.grant,
        model: profile.model,
        memory: profile.hasMemory,
        onlyUses: pickAccountLimits(profile.accounts, options.accounts.types),
      } as const;

      if (access.kind === 'distribution') {
        return active;
      }

      return { ...active, operations: [...access.operations, ...options.keptOperations] };
    }),

    // The same, by the actor that an action carries.
    readByActor: kit.readPort(async (tx, actorID: string): Promise<AgentRead> => {
      const stored = await readAgent(tx, parts, { kind: 'actor', actorID });

      return stored?.read ?? { kind: 'missing' };
    }),
  };
}
