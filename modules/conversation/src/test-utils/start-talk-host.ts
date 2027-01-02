import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import type { KernelPorts, Policy } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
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
const THREAD = { type: 'threads.thread', id: CONVERSATION_THREAD_ID };

// The conversation on a host whose workers run, with a scripted model that can dig, post letters and
// ask to forget. A test restarts it or crashes it, and goes on with the same model and the same jobs.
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
      services: [
        ...built.services,
        search.create({
          openKeywordIndex: buildFakeKeywordIndex,
          encoder: {
            id: 'test',
            open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })),
          },
          report: () => {},
        }),
      ] as const,
      policy: built.guardPolicy(decide),
      outbox: built.outbox,
      open: built.open,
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

  const readTurnViews = async (inboxID: string = CONVERSATION_THREAD_ID) => {
    const read = await you().actByName('agent.turns', {
      threadID: inboxID,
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
    askInConversation: (to: string, inboxID = CONVERSATION_THREAD_ID) =>
      testHost.host
        .capability(assistant, ['yard.mail'], { cause: [{ ...THREAD, id: inboxID }] })
        .actByName('yard.mail', { to }),
    askFromStartedThread: () =>
      testHost.host
        .capability(assistant, ['yard.mail'], {
          cause: [THREAD, { type: 'threads.thread', id: 'errand-1' }],
        })
        .actByName('yard.mail', { to: 'Sam' }),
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

    // Every action of the conversation that waits or has a send to end, as the page reads them.
    readOpen,

    pressInterrupt: async () => {
      await you().actByName('agent.interrupt', { threadID: CONVERSATION_THREAD_ID });
    },

    // Presses Stop, which holds the conversation and ends its turn, then Cancel on each send of it that
    // is still queued. No feature here sets a timer.
    pressStop: async () => {
      const records = await readOpen();

      const sendIDs = records.flatMap((record) =>
        record.sends
          .filter((send) => send.outcome === 'pending' && send.state === 'queued')
          .map((send) => send.sendID),
      );

      const held = await you().act('kernel.pause', { only: THREAD });

      pickDoneValue(held);

      const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

      const ended = await you().act('conversation.stop', { threadID, sendIDs: [] });

      pickDoneValue(ended);

      if (sendIDs.length === 0) {
        return [];
      }

      const cancelled = await you().act('conversation.stop', { threadID, sendIDs });

      return pickDoneValue(cancelled).stopped;
    },

    // What the page does on Resume.
    pressResume: async () => {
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
  };
}
