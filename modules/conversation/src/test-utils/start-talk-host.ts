import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import type { KernelPorts, Policy } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { schemas } from '../ordinary/schemas.ts';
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

type ThreadID = ReturnType<typeof schemas.threadIDInput.parse>;

// An agent's place in a thread, whose inbox its turns run on.
interface TalkPlace {
  readonly threadID: string;
  readonly membershipID: string;
  readonly inboxID: string;
}

// The conversation on a host whose workers run, with a scripted model that can dig, post letters and
// ask to forget. The user's first post opens a thread with one agent, and each later one goes to it. A
// test restarts it or crashes it, and goes on with the same model and the same jobs.
export async function startTalkHost(
  options: Pick<TestConversationOptions, 'renderCompaction' | 'ordinary'> = {},
) {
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
      capability: ports.capability,
      ...options,
      ownerID: owner.id,
      assistantID: assistant.id,
      scripted,
      surfaces: [buildPlainSurface()],
      operationsFor: () => ['yard.dig', 'yard.mail', 'conversation.forget'],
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

  const you = () => testHost.capability();

  const readThread = async (threadID: ThreadID) => {
    const read = await you().act('conversation.read-thread', { threadID });

    return pickDoneValue(read);
  };

  // Opens a thread with the message, which wakes its one agent.
  const openThread = async (message: string) => {
    const opened = await you().act('conversation.create-thread', { message });

    const receipt = pickDoneValue(opened);
    const threadID = schemas.threadIDInput.parse(receipt.threadID);

    const page = await readThread(threadID);

    const [participant] = page.thread.participants;

    invariant(participant !== undefined, 'the thread has its agent');

    return { ...participant, threadID, messageID: receipt.messageID };
  };

  const current: { thread: Awaited<ReturnType<typeof openThread>> | null } = { thread: null };

  const getThread = () => {
    invariant(current.thread !== null, 'a post opens the thread first');

    return current.thread;
  };

  const readTurnViews = async (inboxID: string = getThread().inboxID) => {
    const read = await you().actByName('agent.turns', {
      threadID: inboxID,
      sinceMs: 0,
    });

    return turnsSchema.parse(pickDoneValue(read));
  };

  const readOpen = async () => {
    const read = await you().act('kernel.activity', {
      about: { type: 'threads.thread', id: getThread().inboxID },
      state: 'open',
      limit: 200,
    });

    return pickDoneValue(read).records;
  };

  return {
    you,
    getThread,
    openThread,
    readThread,

    // A letter that an agent of the thread posts outside any turn.
    askInThread: (to: string, place: TalkPlace = getThread()) =>
      testHost.host
        .capability(assistant, ['yard.mail'], {
          cause: [
            { type: 'conversation.membership', id: place.membershipID },
            { type: 'conversation.thread', id: place.threadID },
            { type: 'threads.thread', id: place.inboxID },
          ],
        })
        .actByName('yard.mail', { to }),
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
      if (current.thread === null) {
        current.thread = await openThread(text);

        return current.thread.messageID;
      }

      const threadID = current.thread.threadID;

      const page = await readThread(threadID);

      const sent = await you().act('conversation.send', {
        threadID,
        membershipVersion: page.thread.membershipVersion,
        message: text,
      });

      return pickDoneValue(sent).messageID;
    },

    // What each message of the thread says, oldest first, null for one that is forgotten.
    readTexts: async () => {
      const page = await readThread(getThread().threadID);

      return page.messages.map((message) => message.text);
    },
    readTurns: async (inboxID?: string) => {
      const turns = await readTurnViews(inboxID);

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

    // Every action of the thread that waits or has a send to end, as the page reads them.
    readOpen,

    pressInterrupt: async () => {
      await you().actByName('agent.interrupt', { threadID: getThread().inboxID });
    },

    // What the page does on Pause.
    pressPause: async () => {
      const held = await you().act('kernel.pause', { only: buildHold(getThread().threadID) });

      pickDoneValue(held);
    },

    // What the page does on Stop: it holds the thread, then ends each running turn of it.
    pressStop: async () => {
      const threadID = getThread().threadID;

      const held = await you().act('kernel.pause', { only: buildHold(threadID) });

      pickDoneValue(held);

      const ended = await you().act('conversation.stop', { threadID, sendIDs: [] });

      pickDoneValue(ended);
    },

    // What the page does to cancel each send of the thread that is still queued. It gives their IDs.
    cancelQueued: async () => {
      const records = await readOpen();

      const sendIDs = records.flatMap((record) =>
        record.sends
          .filter((send) => send.outcome === 'pending' && send.state === 'queued')
          .map((send) => send.sendID),
      );

      const ended = await you().act('conversation.stop', {
        threadID: getThread().threadID,
        sendIDs,
      });

      return pickDoneValue(ended).stopped;
    },

    // What the page does on Resume.
    pressResume: async () => {
      const ended = await you().act('kernel.resume', { only: buildHold(getThread().threadID) });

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
  };
}

// One hold on the thread pauses each agent there.
function buildHold(threadID: string) {
  return { type: 'conversation.thread', id: threadID };
}
