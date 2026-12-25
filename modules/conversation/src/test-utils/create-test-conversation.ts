import { agent, createModelWords } from '@heynixie/agent';
import type { AgentService, AgentSurface } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedProvider, ScriptedReply } from '@heynixie/agent/test-utils';
import { threads } from '@heynixie/threads';
import type { GiveFiles } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { createConversation } from '../chat/create-conversation.ts';
import type { CreateConversationOptions } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';

export interface TestConversationOptions {
  readonly ownerID: string;
  readonly assistantID: string;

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

  // Gives a message's files to the thread it goes to. Left out, each is given.
  readonly giveFiles?: GiveFiles;

  // What an action works for. Left out, none is known.
  readonly readActionWork?: CreateConversationOptions['readActionWork'];

  // Whether the assistant reads a line about a forget. Left out, it does.
  readonly tellsForgets?: boolean;

  // The words that ask for a summary. Left out, the agent's own.
  readonly renderCompaction?: CreateConversationOptions['renderCompaction'];

  // The time a wait counts from, while an import sets it.
  readonly readCarriedAfterMs?: () => number | null;
}

// The conversation with the services it runs on, for the test of a package that writes or reads it.
// The model is scripted.
export function createTestConversation(options: TestConversationOptions) {
  const scripted = options.scripted ?? buildScriptedProvider(options.replies);
  const replies = options.scripted === undefined ? options.replies : [];
  const zone = options.zone ?? 'UTC';
  const readZone = () => Promise.resolve(zone);

  const chat = createConversation({
    renderSystem: () => Promise.resolve('Answer briefly.'),
    ownerName: 'Robin',
    readZone,
    ...(options.readCarriedAfterMs === undefined
      ? {}
      : { readCarriedAfterMs: options.readCarriedAfterMs }),
    wordForUser: () => Promise.resolve(null),
    readToolUses: (wired, query) => running.readToolUses(wired, query),
    readActionWork: options.readActionWork ?? (() => Promise.resolve(null)),
    tellsForgets: options.tellsForgets ?? true,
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
          isPriced: true,
          model: 'orchard-large',
          contextWindow: 200_000,
          reaches: [{ origin: 'https://models.orchard.test' }],
          send: () => Promise.reject(new Error('the scripted model sends nothing')),
        } as const);

  const running: AgentService = agent.create({
    harness: () => scripted.provider,
    model: { readModel: () => Promise.resolve(modelRead) },
    scrubber: { scrubText: (text) => text, scanText: () => null },
    watchedThreadID: CONVERSATION_THREAD_ID,
    startsLoaded: 'all',
    surfaces: options.surfaces ?? [],
    readContext: () => Promise.resolve([]),
    words: createModelWords({ readZone, files: null }),
    ownerName: 'Robin',
    appVersion: '2.0.0',
    outage: null,
  });

  const service = threads.create({
    actorID: options.assistantID,
    userID: options.ownerID,
    operationsFor: options.operationsFor ?? (() => []),
    isKindNamed: () => true,
    wakeLimit: { times: 20, tells: CONVERSATION_THREAD_ID },
    giveFiles: options.giveFiles ?? (() => Promise.resolve(null)),
  });

  return {
    features: [chat.feature] as const,
    services: [timers.create({ readZone }), service, running] as const,

    // Opens the conversation's thread, as each start of nixie does.
    open: chat.open,
    guardPolicy: chat.guardPolicy,
    guardOutbox: chat.guardOutbox,
    outbox: service.outbox,

    // Every request the model got, in order.
    requests: scripted.requests,
  };
}
