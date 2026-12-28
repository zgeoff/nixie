import { CONVERSATION_THREAD_ID, createConversation } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { Actors } from '../start/types.ts';
import { pickToolOperations } from '../threads/pick-tool-operations.ts';
import type { NamedTool } from '../threads/pick-tool-operations.ts';
import { IDLE_WAKE_SENTENCE } from './constants.ts';

type ConversationOptions = Parameters<typeof createConversation>[0];

export interface NixieConversationNeeds extends Pick<
  ConversationOptions,
  | 'ownerName'
  | 'readZone'
  | 'wordForUser'
  | 'readDeviceName'
  | 'readToolUses'
  | 'renderCompaction'
  | 'idleWake'
> {
  readonly actors: Actors;

  // The ID of the agent that every thread runs as.
  readonly readAgentID: ConversationOptions['readAgentID'];

  // The session prompt, and the persona in it, as the user has them now.
  readonly renderSession: () => string;
  readonly readPersona: (wired: WiredRead) => Promise<string>;

  // The tools that a thread may be narrowed to, by the names a model knows them by.
  readonly listTools: () => readonly NamedTool[];
}

// The conversation as the standard distribution wires it. Every thread runs as the assistant's agent,
// and a blind review is given neither the user's prompt nor their persona.
export function buildNixieConversation(needs: NixieConversationNeeds) {
  return createConversation({
    readAgentID: needs.readAgentID,

    // The user types each command on the host, so what it does is the user's own.
    userIDs: [needs.actors.owner.id, needs.actors.host.id],
    renderSystem: (_wired, inbox) => {
      const system = inbox.isBlind ? '' : needs.renderSession();

      // The clock wakes the main chat alone.
      const isWoken = needs.idleWake !== undefined && inbox.inboxID === CONVERSATION_THREAD_ID;
      const prompt = isWoken ? `${system}\n\n${IDLE_WAKE_SENTENCE}` : system;

      return Promise.resolve(prompt);
    },
    readPersona: (wired, inbox) => (inbox.isBlind ? Promise.resolve('') : needs.readPersona(wired)),
    findToolOperations: (_wired, names) => {
      const operations = pickToolOperations(names, needs.listTools());

      return Promise.resolve(operations);
    },
    ownerName: needs.ownerName,
    readZone: needs.readZone,
    wordForUser: needs.wordForUser,
    readToolUses: needs.readToolUses,
    ...(needs.readDeviceName === undefined ? {} : { readDeviceName: needs.readDeviceName }),
    ...(needs.renderCompaction === undefined ? {} : { renderCompaction: needs.renderCompaction }),
    ...(needs.idleWake === undefined ? {} : { idleWake: needs.idleWake }),
  });
}
