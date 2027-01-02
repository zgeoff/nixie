import { agent, createModelWords } from '@heynixie/agent';
import type { AgentService, AgentSurface, WriteUpdate } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedProvider, ScriptedReply } from '@heynixie/agent/test-utils';
import type { KernelPorts } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { GiveFiles } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { createConversation } from '../chat/create-conversation.ts';
import type { CreateConversationOptions } from '../chat/types.ts';

export interface TestConversationOptions {
  readonly capability: KernelPorts['capability'];
  readonly ownerID: string;
  readonly assistantID: string;
  readonly ordinary?: CreateConversationOptions['ordinary'];

  // The model's answers in order. Left out, a turn waits for a model.
  readonly replies?: readonly ScriptedReply[];

  // The model itself, in place of its answers, for a test that queues them as it goes or restarts.
  readonly scripted?: ScriptedProvider;

  // The tool sets of the model. Left out, it gets no tool.
  readonly surfaces?: readonly AgentSurface[];

  // The operations each kind of thread may call or wait for. Left out, none.
  readonly operationsFor?: (kind: string) => readonly string[];

  // The user's zone. Left out, UTC.
  readonly zone?: string;

  readonly wakeLimit?: { readonly times: number };

  // Gives a message's files to the thread it goes to. Left out, each is given.
  readonly giveFiles?: GiveFiles;

  // The words that ask for a summary. Left out, the agent's own.
  readonly renderCompaction?: CreateConversationOptions['renderCompaction'];

  // Hears what a page that follows the conversation is told. Left out, nobody does.
  readonly onUpdate?: WriteUpdate;
}

// The conversation with the services it runs on, for the test of a package that writes or reads it.
// The model is scripted.
export function createTestConversation(options: TestConversationOptions) {
  const scripted = options.scripted ?? buildScriptedProvider(options.replies);
  const replies = options.scripted === undefined ? options.replies : [];
  const zone = options.zone ?? 'UTC';
  const readZone = () => Promise.resolve(zone);

  const chat = createConversation({
    readPrompt: () => Promise.resolve({ system: 'Answer briefly.' }),
    ownerName: 'Robin',
    readZone,
    wordForUser: () => Promise.resolve(null),
    readToolUses: (wired, query) => running.readToolUses(wired, query),
    ...(options.ordinary === undefined ? {} : { ordinary: options.ordinary }),
    ...(options.renderCompaction === undefined
      ? {}
      : { renderCompaction: options.renderCompaction }),
  });

  const modelRead =
    replies === undefined
      ? ({ kind: 'model', provider: null, text: 'No model is chosen yet.' } as const)
      : ({
          kind: 'ready',
          provider: 'orchard',
          choice: { provider: 'orchard', model: 'orchard-large', effort: 'high' },
          profile: null,
          model: 'orchard-large',
          contextWindow: 200_000,
          reaches: [{ origin: 'https://models.orchard.test' }],
          send: () => Promise.reject(new Error('the scripted model sends nothing')),
        } as const);

  const running: AgentService = agent.create({
    harness: () => scripted.provider,
    model: { readModel: () => Promise.resolve(modelRead) },
    scrubber: { scrubText: (text) => text, scanText: () => null },
    startsLoaded: 'all',
    surfaces: options.surfaces ?? [],
    readContext: () => Promise.resolve([]),
    words: createModelWords({ readZone, files: null }),
    ownerName: 'Robin',
    appVersion: '2.0.0',
    outage: null,
    ...(options.onUpdate === undefined ? {} : { onUpdate: options.onUpdate }),
  });

  const service = threads.create({
    capability: options.capability,
    worker: options.assistantID,
    isUserMessage: (id) => id === options.ownerID,
    operationsFor: options.operationsFor ?? (() => []),
    isKindNamed: () => true,
    wakeLimit: options.wakeLimit ?? { times: 20 },
    giveFiles: options.giveFiles ?? (() => Promise.resolve(null)),
  });

  // The posting and reading of one conversation stay beside ordinary threads, so a test can write the
  // inbox messages that an installation from before threads holds.
  const feature = {
    ...chat.feature,
    operations: { ...chat.singleThreadFeature.operations, ...chat.feature.operations },
  };

  return {
    features: [feature] as const,
    services: [timers.create({ readZone }), service, running] as const,

    // Opens the conversation's inbox, and makes a thread of it where there are threads, as an
    // upgrade from before threads does.
    open: async (wired: Parameters<typeof chat.open>[0]) => {
      await chat.open(wired);
      await chat.adopt(wired);
    },

    // The two halves of the above, for the test of an upgrade that has one of them alone.
    openInbox: chat.open,
    adopt: chat.adopt,
    guardPolicy: chat.guardPolicy,
    outbox: service.outbox,
    ordinary: chat.ordinary,

    // Every request the model got, in order.
    requests: scripted.requests,
  };
}
