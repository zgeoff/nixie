import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import type { KernelPorts, Policy, WriteTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import type { ConversationCaller } from '../thread/types.ts';
import { buildPlainSurface } from './build-plain-surface.ts';
import { buildYard, createYardJobs } from './build-yard.ts';
import { createTestConversation } from './create-test-conversation.ts';
import type { TestConversationOptions } from './create-test-conversation.ts';
import { pickDoneValue } from './pick-done-value.ts';

const toolSchema = z.object({
  name: z.string(),
  outcome: z.string().nullable(),
  actionID: z.string().nullable(),
});

const turnSchema = z.object({ outcome: z.string().nullable(), tools: z.array(toolSchema) });
const turnsSchema = z.array(turnSchema);

// What the agent may do from one of its runner threads, in a test that acts as it does.
const AGENT_OPERATIONS = [
  'conversation.create',
  'conversation.send',
  'conversation.history',
  'conversation.find',
  'conversation.read',
  'conversation.forget',
  'conversation.stop-check',
] as const;

const THREAD = { type: 'threads.thread', id: CONVERSATION_THREAD_ID };

type TalkHostOptions = Pick<
  TestConversationOptions,
  | 'renderCompaction'
  | 'renderSystem'
  | 'renderBlindSystem'
  | 'idleWake'
  | 'checkModel'
  | 'findToolOperations'
  | 'readAgentID'
  | 'readPersona'
> & {
  // Operations every thread may call, beside the yard's.
  readonly operations?: readonly string[];

  // Operations that no thread may call once a test adds them here, as a changed table leaves them.
  readonly removed?: ReadonlySet<string>;
};

// The conversation on a host whose workers run, with a scripted model that can dig, post letters and
// ask to forget. A test restarts it or crashes it, and goes on with the same model and the same jobs.
export async function startTalkHost(options: TalkHostOptions = {}) {
  const owner = { id: 'owner', label: 'Owner' };
  const assistant = { id: 'assistant', label: 'Assistant' };
  const scripted = buildScriptedProvider();
  const jobs = createYardJobs();

  // The kind of each update that a page is told, oldest first.
  const updates: string[] = [];

  // The operations that the rules ask about.
  const asking = new Set<string>();

  const decide: Policy = (_wired, input) =>
    Promise.resolve({
      kind:
        input.check.kind === 'new' && input.actor.id !== owner.id && asking.has(input.operation)
          ? 'ask'
          : 'allow',
      reason: { text: 'the test policy', credits: [] },
    });

  const createParts = (ports: KernelPorts) => {
    const built = createTestConversation({
      ...options,
      ownerID: owner.id,
      assistantID: assistant.id,
      scripted,
      surfaces: [buildPlainSurface()],
      operationsFor: () =>
        ['yard.dig', 'yard.mail', 'conversation.forget', ...(options.operations ?? [])].filter(
          (name) => options.removed?.has(name) !== true,
        ),
      onUpdate: (update) => {
        updates.push(update.kind);
      },
    });

    return {
      ports,
      features: [...built.features, buildYard(jobs)] as const,
      services: built.services,
      policy: built.guardPolicy(decide),
      outbox: built.outbox,
      open: built.open,
      readInbox: built.readInbox,
      canReadRecord: built.canReadRecord,
    };
  };

  let parts = createParts(createKernelPorts());

  let testHost = await startTestHost({
    features: parts.features,
    services: parts.services,
    actors: [owner, assistant],
    startMs: 1_800_000_000_000,
    policy: (wired, input) => parts.policy(wired, input),
    outbox: (wired, notice) => parts.outbox(wired, notice),

    // Read again at the next start, because a crashed host never lets its ports go.
    get ports() {
      return parts.ports;
    },
    workers: 'running',
  });

  await testHost.write(parts.features[0], (tx) => parts.open(tx.wired));

  const you = () => testHost.capability();

  const readTurnViews = async () => {
    const read = await you().actByName('agent.turns', {
      threadID: CONVERSATION_THREAD_ID,
      sinceMs: 0,
    });

    return turnsSchema.parse(pickDoneValue(read));
  };

  const readOpen = async () => {
    const read = await you().act('kernel.activity', { about: THREAD, state: 'open', limit: 200 });

    return pickDoneValue(read).records;
  };

  return {
    you,
    askForTask: () =>
      testHost.host
        .capability(assistant, ['yard.mail'], {
          cause: [THREAD, { type: 'threads.thread', id: 'task-1' }],
        })
        .actByName('yard.mail', { to: 'Sam' }),

    // The agent as it acts from one of its runner threads.
    agentAt: (inboxID: string) =>
      testHost.host.capability(assistant, AGENT_OPERATIONS, {
        cause: [{ type: 'threads.thread', id: inboxID }],
      }),
    asking,
    jobs,
    updates,
    requests: scripted.requests,
    script: scripted.push,
    settle: () => waitForQuiet(),
    advanceClock: (durationMs: number) => {
      testHost.clock.advance(durationMs);
    },

    // Queues an answer that stops after its first word until the test releases it.
    scriptHeld: (reply: ScriptedReply) => {
      const entered = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();

      scripted.push({
        ...reply,
        gate: gate.promise,
        when: () => {
          entered.resolve();

          return true;
        },
      });

      return { entered: entered.promise, release: gate.resolve };
    },
    post: async (text: string) => {
      const posted = await you().act('conversation.post', { text });

      return pickDoneValue(posted).messageID;
    },

    // What each message of the conversation says, oldest first.
    readTexts: async () => {
      const read = await you().act('conversation.read', {});

      return pickDoneValue(read).map((message) =>
        'text' in message ? message.text : message.state,
      );
    },
    readTurns: async () => {
      const turns = await readTurnViews();

      return turns.map((turn) => ({
        outcome: turn.outcome,
        tools: turn.tools.map((tool) => ({ name: tool.name, outcome: tool.outcome })),
      }));
    },

    // The action of each tool call that began one, oldest first.
    readActionIDs: async () => {
      const turns = await readTurnViews();

      return turns
        .flatMap((turn) => turn.tools)
        .flatMap((tool) => (tool.actionID === null ? [] : [tool.actionID]));
    },

    readQuestions: async () => {
      const read = await you().act('kernel.questions', { state: 'open' });

      return pickDoneValue(read);
    },

    // Every action of the conversation that waits or has a send to end, as the page reads them.
    readOpen,

    pressInterrupt: async () => {
      await you().actByName('agent.interrupt', { threadID: CONVERSATION_THREAD_ID });
    },

    // What the page does on Stop: it holds the conversation, then names each send of it that is still
    // queued. No feature here sets a timer.
    pressStop: async () => {
      const records = await readOpen();

      const sendIDs = records.flatMap((record) =>
        record.sends
          .filter((send) => send.outcome === 'pending' && send.state === 'queued')
          .map((send) => send.sendID),
      );

      const held = await you().act('kernel.pause', { only: THREAD });

      pickDoneValue(held);

      const ended = await you().act('conversation.stop', { sendIDs });

      return pickDoneValue(ended).stopped;
    },

    // What the page does on Restart.
    pressRestart: async () => {
      const ended = await you().act('kernel.resume', { only: THREAD });

      pickDoneValue(ended);
    },

    // Stops nixie, and starts it again.
    restart: async () => {
      parts = createParts(parts.ports);

      testHost = await testHost.restart(parts.features, parts.services);
    },

    // At most once in a test, and before any restart.
    crash: async () => {
      parts = createParts(createKernelPorts());

      testHost = await testHost.crash(parts.features, parts.services);
    },
    readOpenedLog: () => testHost.readOpenedLog(),

    // Runs a write or a read as the feature does, for what it keeps or hands its runner.
    writeAsFeature: <T>(write: (tx: WriteTx<ChatScope>) => Promise<T>) =>
      testHost.write(parts.features[0], (tx) => write(tx)),

    // The ports the distribution wires, as it asks them.
    readInbox: (inboxID: string) =>
      testHost.write(parts.features[0], (tx) => parts.readInbox(tx.wired, inboxID)),
    canReadRecord: (caller: ConversationCaller, inboxID: string) =>
      testHost.write(parts.features[0], (tx) => parts.canReadRecord(tx.wired, caller, inboxID)),
  };
}
