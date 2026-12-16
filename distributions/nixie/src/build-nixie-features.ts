import { conversation } from '@heynixie/conversation';
import type { CallResult, JsonValue, OperationsOf } from '@heynixie/core';
import { MEMORY_TOOL_SPECS, memory, memoryContext } from '@heynixie/memory';
import type { ContextInput, ContextOutput, Encoder, KeywordIndex } from '@heynixie/memory';
import { inactiveModelLoop, modelLoop } from '@heynixie/model-loop';
import type { ModelProvider, ReadHold, WriteUpdate } from '@heynixie/model-loop';
import { notebook } from '@heynixie/notebook';
import { reminders } from '@heynixie/reminders';
import { scheduling, timers } from '@heynixie/scheduling';
import { buildConversationThread } from './build-conversation-thread.ts';
import type { ReadMessages } from './build-conversation-thread.ts';
import type { Effect } from './rules/types.ts';

type AssistantDispatch = (name: string, input: JsonValue) => Promise<CallResult<unknown>>;

// The running host's side of the features, bound once the host starts: every call made before then
// comes back stopped.
export interface NixieHostPorts {
  readonly dispatch: AssistantDispatch;
  readonly readMessages: ReadMessages;
  readonly callContext: (input: ContextInput) => Promise<CallResult<ContextOutput>>;
  readonly readAssistantID: () => string | null;

  // Hands each streamed part of a model turn to the clients that follow the live stream.
  readonly writeUpdate: WriteUpdate;
  readonly readHold: ReadHold;
}

// A model the loop may run: a provider whose guest runs in a sandbox, and its turn settings.
export interface NixieModel {
  readonly provider: ModelProvider;
  readonly system: string;
  readonly contextWindow: number;
}

// The model the loop runs on the conversation, and the running host's ports it calls through.
interface NixieAssistant {
  readonly model: NixieModel;
  readonly host: NixieHostPorts;
}

export interface NixieFeaturePorts {
  readonly keywordIndex: KeywordIndex;

  // Leave it out to run memory's search on keywords alone.
  readonly encoder?: Encoder;

  // Leave it out for install, import or a host that runs no model: the loop then runs no turn, and
  // its transcript stays readable.
  readonly assistant?: NixieAssistant;
}

// The one file that decides which features this distribution runs. Leaving a feature out means
// deleting its import, its line below, its grants and its policy rules here, and nothing else.
export function buildNixieFeatures(ports: NixieFeaturePorts) {
  const inbox = conversation();
  const reminding = reminders({ timers, deliver: inbox.receiveFrom('reminders') });
  const assistant = ports.assistant;

  const loop =
    assistant === undefined
      ? inactiveModelLoop()
      : modelLoop({
          provider: assistant.model.provider,
          dispatch: assistant.host.dispatch,
          threads: [
            buildConversationThread(
              inbox,
              assistant.host.readMessages,
              assistant.host.readAssistantID,
            ),
          ],
          system: assistant.model.system,
          tools: MEMORY_TOOL_SPECS,
          context: [memoryContext({ callContext: assistant.host.callContext })],
          onUpdate: assistant.host.writeUpdate,
          settings: { contextWindow: assistant.model.contextWindow },
          readHold: assistant.host.readHold,
        });

  return [
    inbox,
    reminding,
    scheduling({ handlers: { reminders: reminding.onDue } }),
    notebook(),
    memory({
      keywordIndex: ports.keywordIndex,
      ...(ports.encoder === undefined ? {} : { encoder: ports.encoder }),
    }),
    loop,
  ] as const;
}

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

export type NixieOperations = OperationsOf<NixieFeatures>;

// The operations each role's client may name; any other is out of scope. Only the owner may forget
// a reminder, a message or a memory, and read or interrupt the loop. The assistant owns the
// notebook and may forget its own notes. Frozen, so no caller can widen a grant at run time.
export const nixieGrants = Object.freeze({
  owner: Object.freeze([
    'conversation.post',
    'conversation.read',
    'conversation.forget',
    'reminders.set',
    'reminders.list',
    'reminders.reschedule',
    'reminders.cancel',
    'reminders.forget',
    'notebook.write',
    'notebook.edit',
    'notebook.read',
    'notebook.list',
    'notebook.find',
    'notebook.versions',
    'notebook.link',
    'notebook.retire',
    'notebook.forget',
    'memory.remember',
    'memory.edit',
    'memory.retire',
    'memory.restore',
    'memory.pin',
    'memory.recall',
    'memory.context',
    'memory.forget',
    'loop.interrupt',
    'loop.transcript',
  ] as const),
  assistant: Object.freeze([
    'conversation.post',
    'conversation.read',
    'reminders.set',
    'reminders.list',
    'reminders.reschedule',
    'reminders.cancel',
    'notebook.write',
    'notebook.edit',
    'notebook.read',
    'notebook.list',
    'notebook.find',
    'notebook.versions',
    'notebook.link',
    'notebook.retire',
    'notebook.forget',
    'memory.remember',
    'memory.edit',
    'memory.retire',
    'memory.restore',
    'memory.pin',
    'memory.recall',
    'memory.context',
  ] as const),
}) satisfies Readonly<Record<'owner' | 'assistant', readonly (keyof NixieOperations)[]>>;

export type NixieGrant = (typeof nixieGrants)[keyof typeof nixieGrants][number];

type AssistantGrant = (typeof nixieGrants.assistant)[number];

// What each operation the assistant may call does, in v1's effect words, which the owner's rules
// name. null marks a call the host makes for the loop, such as reading the thread or posting a
// reply: v1 made it without a tool, and no rule decided it.
export const nixieAssistantEffects = Object.freeze({
  'conversation.post': null,
  'conversation.read': null,
  'reminders.set': ['schedule'],
  'reminders.list': ['read'],
  'reminders.reschedule': ['schedule'],
  'reminders.cancel': ['schedule'],
  'notebook.write': ['write'],
  'notebook.edit': ['write'],
  'notebook.read': ['read'],
  'notebook.list': ['read'],
  'notebook.find': ['read'],
  'notebook.versions': ['read'],
  'notebook.link': ['write'],
  'notebook.retire': ['write'],
  'notebook.forget': ['delete'],
  'memory.remember': ['memory_write'],
  'memory.edit': ['memory_write'],
  'memory.retire': ['memory_write'],
  'memory.restore': ['memory_write'],
  'memory.pin': ['memory_write'],
  'memory.recall': ['read'],
  'memory.context': null,
} as const) satisfies Readonly<Record<AssistantGrant, readonly Effect[] | null>>;
