import { agent, createModelWords } from '@heynixie/agent';
import type { AgentService, AgentSurface, WriteUpdate } from '@heynixie/agent';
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

  // The words that ask for a summary. Left out, the agent's own.
  readonly renderCompaction?: CreateConversationOptions['renderCompaction'];

  // Hears what a page that follows the conversation is told. Left out, nobody does.
  readonly onUpdate?: WriteUpdate;

  // The system prompt of each inbox. Left out, one line for every inbox.
  readonly renderSystem?: CreateConversationOptions['renderSystem'];

  // The instructions that blind work gets. Left out, none.
  readonly renderBlindSystem?: CreateConversationOptions['renderBlindSystem'];

  // Who the assistant is, as a part of the prompt. Left out, nothing is read.
  readonly readPersona?: CreateConversationOptions['readPersona'];

  // The registry's ID of the original agent. Left out, one that is bound and is no actor's ID.
  readonly readAgentID?: CreateConversationOptions['readAgentID'];

  // Wakes the main chat once it sat idle. Left out, nothing does.
  readonly idleWake?: CreateConversationOptions['idleWake'];

  // What the threads ask of the distribution. Left out, no model and no tool name is known.
  readonly checkModel?: CreateConversationOptions['checkModel'];
  readonly findToolOperations?: CreateConversationOptions['findToolOperations'];
}

// The conversation with the services it runs on, for the test of a package that writes or reads it.
// The model is scripted.
export function createTestConversation(options: TestConversationOptions) {
  const scripted = options.scripted ?? buildScriptedProvider(options.replies);
  const replies = options.scripted === undefined ? options.replies : [];
  const zone = options.zone ?? 'UTC';
  const readZone = () => Promise.resolve(zone);

  const chat = createConversation({
    readAgentID: options.readAgentID ?? (() => Promise.resolve('agent-original')),
    userIDs: [options.ownerID],
    renderSystem: options.renderSystem ?? (() => Promise.resolve('Answer briefly.')),
    ...(options.renderBlindSystem === undefined
      ? {}
      : { renderBlindSystem: options.renderBlindSystem }),
    ...(options.readPersona === undefined ? {} : { readPersona: options.readPersona }),
    ownerName: 'Robin',
    readZone,
    wordForUser: () => Promise.resolve(null),
    readToolUses: (wired, query) => running.readToolUses(wired, query),
    ...(options.renderCompaction === undefined
      ? {}
      : { renderCompaction: options.renderCompaction }),
    ...(options.idleWake === undefined ? {} : { idleWake: options.idleWake }),
    ...(options.checkModel === undefined ? {} : { checkModel: options.checkModel }),
    ...(options.findToolOperations === undefined
      ? {}
      : { findToolOperations: options.findToolOperations }),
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
    ...(options.onUpdate === undefined ? {} : { onUpdate: options.onUpdate }),
  });

  const service = threads.create({
    // As the distribution wires it: an inbox with no binding names no actor, so it takes no step.
    actorID: async (wired, threadID) => {
      const isUnbound =
        chat.isInboxID(threadID) && (await chat.readInbox(wired, threadID)) === null;

      return isUnbound ? null : options.assistantID;
    },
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
    isInboxID: chat.isInboxID,
    readInbox: chat.readInbox,
    canReadRecord: chat.canReadRecord,
    outbox: service.outbox,

    // Every request the model got, in order.
    requests: scripted.requests,
  };
}
