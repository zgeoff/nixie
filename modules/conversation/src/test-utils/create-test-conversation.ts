import { agent, createModelWords } from '@heynixie/agent';
import type { ThreadMessage } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { threads } from '@heynixie/threads';
import type { GiveFiles, Message } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { createConversation } from '../chat/create-conversation.ts';
import { pickMessageText } from '../chat/operations/pick-message-text.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';

export interface TestConversationOptions {
  readonly ownerID: string;
  readonly assistantID: string;

  // The model's answers in order. Left out, a turn waits for a model.
  readonly replies?: readonly ScriptedReply[];

  // The operations each kind of thread may call or wait for. Left out, none.
  readonly operationsFor?: (kind: string) => readonly string[];

  // The user's zone. Left out, UTC.
  readonly zone?: string;

  // Gives a message's files to the thread it goes to. Left out, each is given.
  readonly giveFiles?: GiveFiles;

  // The time a wait counts from, while an import sets it.
  readonly readCarriedAfterMs?: () => number | null;
}

// The conversation with the services it runs on, for the test of a package that writes or reads it.
// The model is scripted and gets no tool, and a delivered message reads as its
// text, or as its value where it has none.
export function createTestConversation(options: TestConversationOptions) {
  const scripted = buildScriptedProvider(options.replies);
  const replies = options.replies;
  const zone = options.zone ?? 'UTC';
  const readZone = () => Promise.resolve(zone);

  const chat = createConversation({
    renderSystem: () => Promise.resolve({ text: 'Answer briefly.', sources: [] }),
    ownerName: 'Robin',
    readZone,
    ...(options.readCarriedAfterMs === undefined
      ? {}
      : { readCarriedAfterMs: options.readCarriedAfterMs }),
    wordForUser: () => Promise.resolve(null),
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

  const running = agent.create({
    harness: () => scripted.provider,
    readModel: () => Promise.resolve(modelRead),
    watchedThreadID: CONVERSATION_THREAD_ID,
    buildSurface: () => ({
      forStep: () => ({
        readTools: () => Promise.resolve({ loaded: [], carried: [], groups: [] }),
        use: useNoTool,
        findOperation: () => null,
      }),
      wordMessage: (_wired, message) =>
        Promise.resolve({
          messageID: message.id,
          atMs: message.atMs,
          from: pickThreadAuthor(message),
          text: pickMessageText(message) ?? JSON.stringify(message.value),
          source: { type: 'threads.message', id: message.id },
        }),
    }),
    readContext: () => Promise.resolve([]),
    words: createModelWords({ readZone, files: null }),
    newFence: () => 'c0ffee123456',
    scrubText: (text) => text,
    scanText: () => null,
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

    // Every request the model got, in order.
    requests: scripted.requests,
  };
}

function useNoTool() {
  return Promise.reject(new Error('the scripted model has no tool'));
}

function pickThreadAuthor(message: Message): ThreadMessage['from'] {
  if (message.from.kind === 'user') {
    return 'owner';
  }

  return message.from.kind === 'thread' ? 'assistant' : 'sender';
}
