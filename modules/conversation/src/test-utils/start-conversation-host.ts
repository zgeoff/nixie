import { agent } from '@heynixie/agent';
import type { ToolUse } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { messageType, messages, text, threads } from '@heynixie/threads';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { conversation } from '../conversation.ts';

// The conversation on the real threads and agent services, with a scripted model and a garden that
// writes into it.
export async function startConversationHost() {
  const scripted = buildScriptedProvider();
  const helper = { id: 'helper', label: 'Helper' };
  const refused: string[] = [];

  const refuseTool = (used: ToolUse) => {
    refused.push(used.name);

    return Promise.reject(new Error('the conversation has no tools here'));
  };

  const build = () => {
    const talk = conversation({
      system: () => Promise.resolve('You are a helpful assistant.'),
      readSessionLabel: () => Promise.resolve(' Kitchen \n tablet '),
    });

    const service = threads({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: () => ['conversation.read'],
      exchange: { limit: 4, tells: CONVERSATION_THREAD_ID },
    });

    const running = agent({
      harness: () => scripted.provider,
      readModel: () =>
        Promise.resolve({ profile: null, contextWindow: 100_000, send: () => fetch('') }),
      surface: () => ({
        tools: () => ({
          specs: () => Promise.resolve([]),
          use: refuseTool,
        }),
        wordMessage: (message) => {
          const value = text.is(message) ? message.value : null;

          return Promise.resolve({
            messageID: message.id,
            atMs: message.atMs,
            from: message.from.kind === 'thread' ? 'assistant' : 'owner',
            text: value?.text ?? null,
            ...(value?.zone === undefined ? {} : { zone: value.zone }),
            ...(value?.session === undefined ? {} : { sessionLabel: value.session }),
            source: { type: 'threads.message', id: message.id },
          });
        },
      }),
      context: () => Promise.resolve([]),
      zone: 'Australia/Sydney',
      ownerName: 'Robin',
    });

    return { talk, garden: buildGarden(), services: [service, running] as const };
  };

  const current = { parts: build() };

  const first = await startTestHost({
    features: [current.parts.talk.feature, current.parts.garden],
    services: current.parts.services,
    actors: [{ id: 'owner', label: 'Owner' }, helper, { id: 'assistant', label: 'the assistant' }],
    startMs: 1_800_000_000_000,
  });

  const running = { host: first };

  return {
    script: scripted.push,
    requests: scripted.requests,
    clock: first.clock,
    owner: () => running.host.capability(),
    helper: () => running.host.host.capability(helper, ['conversation.post']),
    store: first.store,
    runTurn: () => running.host.runWorker('threads.conversation-1'),
    readLastUserMessageAtMs: () =>
      running.host.read(current.parts.talk.feature, (tx) =>
        current.parts.talk.readLastUserMessageAtMs(tx.wired),
      ),
    describe: (name: 'conversation.post' | 'conversation.forget', words: string) =>
      running.host.read(current.parts.talk.feature, (tx) => {
        const operations = current.parts.talk.feature.operations;

        if (name === 'conversation.post') {
          return Promise.resolve(operations[name].describe({ text: words }, tx));
        }

        return Promise.resolve(operations[name].describe({ messageID: words }, tx));
      }),

    // rebuild: the next start writes every table again from the log.
    restart: async (how: 'plain' | 'rebuild' = 'plain') => {
      if (how === 'rebuild') {
        await seedStaleProjections(first.store);
      }

      current.parts = build();

      running.host = await running.host.restart(
        [current.parts.talk.feature, current.parts.garden],
        current.parts.services,
      );
    },
  };
}

const FILE = z.object({
  file: z.string(),
  name: z.string(),
  bytes: z.number(),
  mediaType: z.string(),
});

// Soil readings that the model reads in words of their own, and a chart that only the user sees.
const reading = messageType({
  value: z.object({ bed: z.string(), moisture: z.number() }),
  words: (shown) => `Bed ${shown.bed} is at ${String(shown.moisture)}%.`,
});

const chart = messageType({ value: z.object({ text: z.string(), file: FILE }), isForUser: true });

function buildGarden() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { note: {} },
    migrations: [],
    uses: { threads: messages({ reading, chart }) },
  });

  const send = kit.operation({
    description: 'Writes a soil reading, or a chart, into the conversation.',
    input: z.object({ noteID: z.string(), chart: FILE.optional() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Send a reading', fields: [] }),
    apply: async (tx, input) => {
      const sent = {
        key: input.noteID,
        copies: [{ type: 'garden.note', id: input.noteID }],
        wake: true,
      };

      if (input.chart === undefined) {
        await kit.uses.threads.deliver(tx.wired, CONVERSATION_THREAD_ID, 'reading', {
          ...sent,
          value: { bed: '3', moisture: 12 },
        });
      } else {
        await kit.uses.threads.deliver(tx.wired, CONVERSATION_THREAD_ID, 'chart', {
          ...sent,
          value: { text: 'Soil by bed', file: input.chart },
        });
      }

      return done(null);
    },
  });

  return kit.feature({ operations: { 'garden.send': send } });
}
