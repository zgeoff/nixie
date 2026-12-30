import type { AgentService, ToolSpec, ToolStep } from '@heynixie/agent';
import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import type { AgentRead } from '@heynixie/agents';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Participant } from '@heynixie/conversation';
import { collectFeatureNames } from '@heynixie/instructions';
import type { PromptProfile, ThreadPromptFacts, ThreadPromptPorts } from '@heynixie/instructions';
import { isUseAllowed } from '@heynixie/kernel';
import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import type { Actors } from '../start/types.ts';
import { IDLE_WAKE_SENTENCE } from './constants.ts';
import type { MakePreviewCapability, OrdinaryPromptPorts } from './types.ts';

interface PromptPortsOptions {
  readonly actors: Actors;
  readonly hasIdleWake: boolean;
  readonly renderPolicy: ThreadPromptPorts['renderPolicy'];
  readonly owner: ThreadPromptFacts['owner'];
  readonly openTools: AgentService['openTools'];
  readonly readRegistry: () => ReturnType<typeof buildNixieAgents>;
  readonly readOrdinary: () => OrdinaryPromptPorts | undefined;
}

interface PromptBinding {
  readonly profile: PromptProfile;

  // Whether nixie puts memory in front of the agent, which it then reads with no tool.
  readonly hasMemory: boolean;
  readonly thread: Participant | null;
}

interface PromptContext {
  readonly tools: readonly ToolSpec[];
  readonly capability: ToolStep['capability'];
}

export function buildNixiePromptPorts(options: PromptPortsOptions) {
  const attached = Promise.withResolvers<MakePreviewCapability | null>();
  const registry = options.readRegistry;
  const ordinary = options.readOrdinary;

  const readProfile: ThreadPromptPorts['readProfile'] = async (wired, caller, agentID) => {
    const implicitID = agentID === null ? await readImplicitAgent(wired, caller, options) : null;
    const selected = agentID ?? implicitID;

    if (
      selected === null ||
      (caller !== null &&
        !isUseAllowed(caller.onlyUses, {
          type: AGENT_SUBJECT_TYPE,
          id: selected,
        }))
    ) {
      return null;
    }

    const agent = await registry().readAgent(wired, selected);

    return agent.kind === 'active' ? buildProfile(agent) : null;
  };

  const readFacts = async (
    wired: WiredRead,
    binding: PromptBinding,
    context: PromptContext,
  ): Promise<ThreadPromptFacts> => {
    const profile = binding.profile;
    const thread = binding.thread;

    const names = new Set(context.tools.map((tool) => tool.name));

    const offered = await context.capability.listOffered(wired);

    const operations = offered.map((listing) => listing.operation);
    const explainsIdle = options.hasIdleWake && thread?.threadID === CONVERSATION_THREAD_ID;

    return {
      owner: options.owner,
      profile,
      thread: thread === null ? null : { id: thread.threadID },
      memory: pickMemory(binding.hasMemory, new Set(operations)),
      canSend: names.has('threads_send'),
      canEndSilently: true,
      hasReminders: names.has('reminders_set'),
      ...(explainsIdle ? { idleWakeGuidance: IDLE_WAKE_SENTENCE } : {}),
      features: collectFeatureNames(operations),
      tools: context.tools.map((tool) => ({ name: tool.name, description: tool.description })),
    };
  };

  const ports: ThreadPromptPorts = {
    renderPolicy: options.renderPolicy,
    subjects: { agent: AGENT_SUBJECT_TYPE, thread: 'conversation.thread' },
    readProfile,
    listSelections: async (wired, caller) => {
      const conversation = ordinary();

      if (conversation === undefined) {
        return { defaultAgentID: null, agents: [] };
      }

      const profiles = await registry().readActiveProfiles(wired);

      const agents = await Promise.all(
        profiles
          .filter((agent) =>
            isUseAllowed(caller.onlyUses, { type: AGENT_SUBJECT_TYPE, id: agent.identity.agentID }),
          )
          .map(async (agent) => {
            const agentID = agent.identity.agentID;

            const threads = await conversation.readAgentThreads(wired, agentID);

            return {
              agentID,
              name: agent.profile.name,
              threads: threads
                .filter((thread) =>
                  isUseAllowed(caller.onlyUses, {
                    type: 'conversation.thread',
                    id: thread.threadID,
                  }),
                )
                .map((thread) => ({
                  threadID: thread.threadID,
                  name: caller.mayUse('conversation.read-thread', [
                    { type: 'conversation.thread', id: thread.threadID },
                  ])
                    ? thread.subject
                    : thread.threadID,
                })),
            };
          }),
      );

      const defaultAgentID = await registry().readDefault(wired);

      return {
        defaultAgentID: agents.some((agent) => agent.agentID === defaultAgentID)
          ? defaultAgentID
          : null,
        agents,
      };
    },
    readSelection: async (wired, caller, selection) => {
      const threadID = selection.threadID;
      const agentID = selection.agentID;

      const uses = [
        { type: AGENT_SUBJECT_TYPE, id: agentID },
        ...(threadID === null ? [] : [{ type: 'conversation.thread' as const, id: threadID }]),
      ];

      if (!uses.every((subject) => isUseAllowed(caller.onlyUses, subject))) {
        return null;
      }

      if (caller.actor.id !== options.actors.owner.id) {
        const origin = await registry().readByActor(wired, caller.actor.id);

        if (
          origin.kind !== 'active' ||
          (origin.access.kind === 'listed' &&
            !origin.access.operations.includes('instructions.render-reference'))
        ) {
          return null;
        }
      }

      const agent = await registry().readAgent(wired, agentID);

      if (agent.kind !== 'active') {
        return null;
      }

      const member =
        threadID === null
          ? null
          : await ordinary()?.resolveParticipant(wired, { threadID, agentID });

      const thread = member ?? null;

      const worker = await registry().resolveWorker(wired, agentID);
      const makeCapability = await attached.promise;

      if (
        (threadID !== null && thread === null) ||
        worker.kind !== 'active' ||
        makeCapability === null
      ) {
        return null;
      }

      const ceiling = 'operations' in worker ? worker.operations : undefined;

      const capability = makeCapability(agent.identity.actor, ceiling, [
        worker.subject,
        ...(worker.grant === null ? [] : [worker.grant]),
        ...(thread === null
          ? []
          : [
              { type: 'conversation.membership' as const, id: thread.membershipID },
              { type: 'threads.thread' as const, id: thread.inboxID },
            ]),
      ]);

      const tools = options.openTools({
        capability,
        thread: { id: thread?.inboxID ?? '', run: null, openedAtMs: 0 },
        stopped: capability.stopped,
        act: () => Promise.resolve({ kind: 'stopped', hasBegun: false }),
        findAction: () => Promise.resolve(null),
      });

      const list = await tools.readTools({ wired, canLoad: false, carried: [] });

      return readFacts(
        wired,
        { profile: buildProfile(agent), hasMemory: agent.profile.hasMemory, thread },
        { tools: list.loaded, capability },
      );
    },
  };

  return {
    ports,
    bind: attached.resolve,
    readCallProfile: async (
      wired: WiredRead,
      actorID: string,
      tools: readonly Pick<ToolSpec, 'name'>[],
    ) => {
      const agent = await registry().readByActor(wired, actorID);

      invariant(agent.kind === 'active', 'a running call has an active agent');

      // A tool that the call has yet to search for is in the agent's own list alone.
      const listed = agent.access.kind === 'listed' ? agent.access.operations : [];
      const loaded = tools.map((tool) => tool.name.replace('_', '.'));

      return {
        profile: buildProfile(agent),
        memory: pickMemory(agent.profile.hasMemory, new Set([...loaded, ...listed])),
      };
    },
    readTurnFacts: async (wired: WiredRead, inboxID: string, context: PromptContext) => {
      const member = await ordinary()?.readParticipation(wired, inboxID);

      const thread = member ?? null;

      const registered = await readTurnAgent(wired, thread, options);

      return registered.kind === 'active'
        ? readFacts(
            wired,
            {
              profile: buildProfile(registered),
              hasMemory: registered.profile.hasMemory,
              thread,
            },
            context,
          )
        : null;
    },
  };
}

async function readImplicitAgent(
  wired: WiredRead,
  caller: ActionOrigin | null,
  options: PromptPortsOptions,
): Promise<string | null> {
  if (caller === null) {
    return null;
  }

  const registry = options.readRegistry();

  if (caller.actor.id === options.actors.owner.id) {
    return registry.readDefault(wired);
  }

  const agent = await registry.readByActor(wired, caller.actor.id);

  return agent.kind === 'active' ? agent.identity.agentID : null;
}

function buildProfile(agent: Extract<AgentRead, { kind: 'active' }>): PromptProfile {
  return {
    ...agent.profile,
    agentID: agent.identity.agentID,
    usesLegacyPersona: agent.identity.isOriginal,
  };
}

// The operations that give an agent the words of its memories.
const READING_OPERATIONS: ReadonlySet<string> = new Set([
  'memory.recall',
  'memory.list',
  'memory.list-unused',
  'memory.read-versions',
  'memory.notices',
]);

// What the agent can do with memory: what its tools allow, and reading where nixie puts memory in
// front of it. The read that does so is no tool.
function pickMemory(
  hasMemory: boolean,
  operations: ReadonlySet<string>,
): ThreadPromptFacts['memory'] {
  const tools = [...operations].filter(
    (operation) => operation.startsWith('memory.') && operation !== 'memory.context',
  );

  const canRead = hasMemory || tools.some((operation) => READING_OPERATIONS.has(operation));
  const canWrite = tools.some((operation) => !READING_OPERATIONS.has(operation));

  if (canWrite) {
    return canRead ? 'read-write' : 'write';
  }

  return canRead ? 'read' : 'off';
}

function readTurnAgent(
  wired: WiredRead,
  thread: Participant | null,
  options: PromptPortsOptions,
): Promise<AgentRead> {
  const registry = options.readRegistry();

  return thread === null
    ? registry.readByActor(wired, options.actors.assistant.id)
    : registry.readAgent(wired, thread.agentID);
}
