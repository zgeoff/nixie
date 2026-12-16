import { conversation } from '@heynixie/conversation';
import type { CallResult, JsonValue, OperationsOf, Policy } from '@heynixie/core';
import { MEMORY_TOOL_SPECS, memory, memoryContext } from '@heynixie/memory';
import type { ContextInput, ContextOutput, Encoder, KeywordIndex } from '@heynixie/memory';
import { inactiveModelLoop, modelLoop } from '@heynixie/model-loop';
import type { ModelProvider, WriteUpdate } from '@heynixie/model-loop';
import { NOTEBOOK_TOOL_SPECS, notebook } from '@heynixie/notebook';
import { reminders } from '@heynixie/reminders';
import { scheduling, timers } from '@heynixie/scheduling';
import { buildConversationThread } from './build-conversation-thread.ts';
import type { ReadMessages } from './build-conversation-thread.ts';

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
          tools: [...MEMORY_TOOL_SPECS, ...NOTEBOOK_TOOL_SPECS],
          context: [memoryContext({ callContext: assistant.host.callContext })],
          onUpdate: assistant.host.writeUpdate,
          settings: { contextWindow: assistant.model.contextWindow },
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

const allow = { kind: 'allow' } as const;

// The grants decide who may call what, so the standard policy allows every granted call. A caller
// that wants holds passes its own policy to startNixie.
export const nixiePolicy: Policy<NixieOperations> = {
  'conversation.post': () => allow,
  'conversation.read': () => allow,
  'conversation.forget': () => allow,
  'reminders.set': () => allow,
  'reminders.reschedule': () => allow,
  'reminders.list': () => allow,
  'reminders.cancel': () => allow,
  'reminders.forget': () => allow,
  'notebook.write': () => allow,
  'notebook.edit': () => allow,
  'notebook.read': () => allow,
  'notebook.list': () => allow,
  'notebook.find': () => allow,
  'notebook.versions': () => allow,
  'notebook.link': () => allow,
  'notebook.retire': () => allow,
  'notebook.forget': () => allow,
  'memory.remember': () => allow,
  'memory.edit': () => allow,
  'memory.retire': () => allow,
  'memory.restore': () => allow,
  'memory.pin': () => allow,
  'memory.recall': () => allow,
  'memory.context': () => allow,
  'memory.forget': () => allow,
  'loop.interrupt': () => allow,
  'loop.transcript': () => allow,
};
