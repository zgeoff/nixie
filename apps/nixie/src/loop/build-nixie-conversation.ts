import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import { DEFAULT_OWNER_NAME } from '@heynixie/instructions';
import type { instructions } from '@heynixie/instructions';
import type { WiredRead } from '@heynixie/kernel';
import type { Actors } from '../start/types.ts';
import { makeModelCheck } from '../threads/make-model-check.ts';
import { makeThreadModels } from '../threads/make-thread-models.ts';
import { pickToolOperations } from '../threads/pick-tool-operations.ts';
import type { NamedTool } from '../threads/pick-tool-operations.ts';
import { IDLE_WAKE_SENTENCE } from './constants.ts';

type ConversationOptions = Parameters<typeof createConversation>[0];

export interface NixieConversationNeeds extends Pick<
  ConversationOptions,
  'ownerName' | 'readZone' | 'wordForUser' | 'readToolUses' | 'renderCompaction' | 'idleWake'
> {
  readonly actors: Actors;

  // The name of the device that a session is signed in on.
  readonly readSessionDevice: (wired: WiredRead, sessionID: string) => Promise<string | null>;

  // The models that the user can choose from and has chosen, which decide what a thread may run on.
  readonly models: Parameters<typeof makeModelCheck>[0];

  // The ID of the agent that every thread runs as.
  readonly readAgentID: ConversationOptions['readAgentID'];

  // The session prompt and the persona in it, as the user has them now, and the built-in safety part.
  readonly instructions: Pick<
    ReturnType<typeof instructions>,
    'renderSession' | 'renderSafety' | 'readPersona'
  >;

  // The features whose tools the conversation has.
  readonly listFeatures: () => readonly string[];

  // The tools that a thread may be narrowed to, by the names a model knows them by.
  readonly listTools: () => readonly NamedTool[];
}

// The conversation as the standard distribution wires it. Every thread runs as the assistant's agent,
// and a blind review is given neither the user's prompt nor their persona.
export function buildNixieConversation(needs: NixieConversationNeeds) {
  const checkModel = makeModelCheck(needs.models);

  const chatting = createConversation({
    readAgentID: needs.readAgentID,

    // The user types each command on the host, so what it does is the user's own.
    userIDs: [needs.actors.owner.id, needs.actors.host.id],
    renderSystem: (_wired, inbox) => {
      const system = needs.instructions.renderSession({
        owner: { name: needs.ownerName },
        features: needs.listFeatures(),
      });

      // The clock wakes the main chat alone.
      const isWoken = needs.idleWake !== undefined && inbox.inboxID === CONVERSATION_THREAD_ID;
      const prompt = isWoken ? `${system}\n\n${IDLE_WAKE_SENTENCE}` : system;

      return Promise.resolve(prompt);
    },

    // Blind work can still be sent messages and files, so it gets the same safety part, which names
    // nobody here.
    renderBlindSystem: () => {
      const system = needs.instructions.renderSafety({
        owner: { name: DEFAULT_OWNER_NAME },
        features: needs.listFeatures(),
      });

      return Promise.resolve(system);
    },
    readPersona: needs.instructions.readPersona,
    checkModel,
    findToolOperations: (_wired, names) => {
      const operations = pickToolOperations(names, needs.listTools());

      return Promise.resolve(operations);
    },
    ownerName: needs.ownerName,
    readZone: needs.readZone,
    wordForUser: needs.wordForUser,
    readToolUses: needs.readToolUses,
    readDeviceName: (wired, cause) => {
      const session = cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE);

      return session === undefined
        ? Promise.resolve(null)
        : needs.readSessionDevice(wired, session.id);
    },
    ...(needs.renderCompaction === undefined ? {} : { renderCompaction: needs.renderCompaction }),
    ...(needs.idleWake === undefined ? {} : { idleWake: needs.idleWake }),
  });

  return { ...chatting, runsOnThreadModels: makeThreadModels(chatting.readInbox, checkModel) };
}
