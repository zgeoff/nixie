import { conversation, presentConversationCall } from '@heynixie/conversation';
import type {
  CallCard,
  CallContext,
  CallResult,
  Client,
  Hold,
  JsonValue,
  OperationsOf,
} from '@heynixie/core';
import { devices } from '@heynixie/devices';
import { MEMORY_TOOL_SPECS, memory, memoryContext } from '@heynixie/memory';
import type { ContextInput, ContextOutput, Encoder, KeywordIndex } from '@heynixie/memory';
import { THREAD_SUBJECT_TYPE, inactiveModelLoop, modelLoop } from '@heynixie/model-loop';
import type { ModelProvider, ReadHold, WriteUpdate } from '@heynixie/model-loop';
import { NOTEBOOK_TOOL_SPECS, notebook, presentNotebookCall } from '@heynixie/notebook';
import { REMINDER_TOOL_SPECS, presentReminderCall, reminders } from '@heynixie/reminders';
import { scheduling, timers } from '@heynixie/scheduling';
import { SKILLS_TOOL_SPECS, skills, skillsContext, skillsGate } from '@heynixie/skills';
import type { Skill, SkillsListOutput } from '@heynixie/skills';
import {
  IDLE_CLOCK_PROMPT,
  TASK_MESSAGE_TOOL,
  TASK_SENDER,
  TASK_TOOL_SPECS,
  tasks,
} from '@heynixie/tasks';
import type { RenderTaskSystem } from '@heynixie/tasks';
import { TIME_TOOL_SPECS, time } from '@heynixie/time';
import { match } from 'ts-pattern';
import { CONVERSATION_THREAD_ID, buildConversationThread } from './build-conversation-thread.ts';
import type { ReadMessages } from './build-conversation-thread.ts';
import type { Effect } from './rules/types.ts';

type AssistantDispatch = (name: string, input: JsonValue) => Promise<CallResult<unknown>>;

// The running host's side of the features, bound once the host starts: every call made before then
// comes back stopped.
export interface NixieHostPorts {
  // The assistant's client as the model names each call, with its whole grant.
  readonly dispatch: AssistantDispatch;

  // The same, narrowed to the operations named and never wider than the assistant's grant, for a
  // task, which may call only the tools it was given.
  readonly dispatchFor: (operations: readonly string[], context?: CallContext) => AssistantDispatch;
  readonly readMessages: ReadMessages;
  readonly callContext: (input: ContextInput) => Promise<CallResult<ContextOutput>>;
  readonly callSkillsList: () => Promise<CallResult<SkillsListOutput>>;
  readonly readAssistantID: () => string | null;

  // Hands each streamed part of a model turn to the clients that follow the live stream.
  readonly writeUpdate: WriteUpdate;
  readonly readHold: ReadHold;
}

// A model the loop may run: a provider whose guest runs in a sandbox, and its turn settings.
export interface NixieModel {
  readonly provider: ModelProvider;
  readonly contextWindow: number;
}

// The model the loop runs on the conversation, its system prompt, and the running host's ports it
// calls through.
interface NixieAssistant {
  readonly model: NixieModel;
  readonly system: string;
  readonly renderTaskSystem: RenderTaskSystem;
  readonly host: NixieHostPorts;

  // How long the conversation idles before the clock wakes it, as v1's conversation.wake_after.
  // Left out, the clock stays off.
  readonly wakeAfterMs?: number;
}

export interface NixieFeaturePorts {
  readonly keywordIndex: KeywordIndex;

  // Leave it out to run memory's search on keywords alone.
  readonly encoder?: Encoder;

  // Leave it out for install, import or a host that runs no model: the loop then runs no turn, and
  // its transcript stays readable.
  readonly assistant?: NixieAssistant;

  // The IANA zone a task schedule set in the owner's zone reads in. UTC when left out.
  readonly ownerZone?: string;

  // The conversation's skills from the owner's definitions folder. None when left out.
  readonly skills?: readonly Skill[];

  // The owner's actor ID, so a job's idle window reads when the owner last spoke from the first
  // worker pass, model or not. Left out only for install and import, which run no worker.
  readonly ownerID?: string;
}

// The tools a task may be given: what the assistant may do itself, but no further tasks, and no
// skills, whose gate guards the conversation only.
const TASK_HELD_TOOLS = [...MEMORY_TOOL_SPECS, ...REMINDER_TOOL_SPECS, ...TIME_TOOL_SPECS];

// Every tool the conversation's model is offered.
const NIXIE_TOOL_SPECS = [
  ...TASK_HELD_TOOLS,
  ...NOTEBOOK_TOOL_SPECS,
  ...TASK_TOOL_SPECS,
  ...SKILLS_TOOL_SPECS,
];

// The tools by name, which a skill's covered tools match.
export const NIXIE_TOOL_NAMES = NIXIE_TOOL_SPECS.map((spec) => spec.name);

// The tools a task may hold, by name, which an imported v1 task schedule's tools must match.
export const NIXIE_TASK_TOOL_NAMES = TASK_HELD_TOOLS.map((spec) => spec.name);

// Every operation a task's call can be: the tools it may hold, and the message tool each task gets.
export const NIXIE_TASK_OPERATIONS = [...TASK_HELD_TOOLS, TASK_MESSAGE_TOOL].map(
  (spec) => spec.operation,
);

// The one file that decides which features this distribution runs. Leaving a feature out means
// deleting its import, its line below, its grants and its policy rules here, and nothing else.
export function buildNixieFeatures(ports: NixieFeaturePorts) {
  const inbox = conversation();
  const reminding = reminders({ timers, deliver: inbox.receiveFrom('reminders') });
  const assistant = ports.assistant;
  const host = assistant?.host;
  const wakeAfterMs = assistant?.wakeAfterMs;

  const delegating = tasks({
    dispatchFor: (operations, context) =>
      host === undefined ? stoppedDispatch : host.dispatchFor(operations, context),
    deliver: inbox.receiveFrom(TASK_SENDER),
    eraseTranscript: (tx, threadID) => {
      tx.erase({ subject: { type: THREAD_SUBJECT_TYPE, id: threadID } });
    },
    tools: TASK_HELD_TOOLS,
    ...(assistant === undefined ? {} : { system: assistant.renderTaskSystem }),
    timers,
    ownerZone: ports.ownerZone ?? 'UTC',
    readLastOwnerMessageAtMs: (tx) =>
      ports.ownerID === undefined ? null : inbox.readLastMessageAtMs(tx, ports.ownerID),
    ...(wakeAfterMs === undefined
      ? {}
      : {
          idleClock: {
            threadID: CONVERSATION_THREAD_ID,
            wakeAfterMs,
            readIdleSinceMs: (tx, threadID) => loop.readIdleSinceMs(tx, threadID),
            wake: (tx, item) => {
              loop.wake(tx, item);
            },
          },
        }),
  });

  const loop =
    assistant === undefined
      ? inactiveModelLoop()
      : modelLoop({
          provider: assistant.model.provider,
          dispatch: assistant.host.dispatch,
          threads: [
            {
              ...buildConversationThread(
                inbox,
                assistant.host.readMessages,
                assistant.host.readAssistantID,
              ),
              canEndSilently: wakeAfterMs !== undefined,
            },
          ],
          pools: [delegating.pool],
          system:
            wakeAfterMs === undefined
              ? assistant.system
              : `${assistant.system}\n\n${IDLE_CLOCK_PROMPT}`,
          tools: NIXIE_TOOL_SPECS,
          context: [
            memoryContext({ callContext: assistant.host.callContext }),
            skillsContext({
              callList: assistant.host.callSkillsList,
              conversationThreadID: CONVERSATION_THREAD_ID,
              contextWindow: assistant.model.contextWindow,
            }),
          ],
          gate: skillsGate({
            callList: assistant.host.callSkillsList,
            conversationThreadID: CONVERSATION_THREAD_ID,
          }),
          onUpdate: assistant.host.writeUpdate,
          settings: { contextWindow: assistant.model.contextWindow },
          readHold: assistant.host.readHold,
        });

  return [
    inbox,
    reminding,
    scheduling({ handlers: { reminders: reminding.onDue, tasks: delegating.onDue } }),
    notebook(),
    memory({
      keywordIndex: ports.keywordIndex,
      ...(ports.encoder === undefined ? {} : { encoder: ports.encoder }),
    }),
    delegating,
    time({ ownerZone: ports.ownerZone ?? 'UTC' }),
    skills({ skills: ports.skills ?? [], tools: NIXIE_TOOL_NAMES }),
    loop,
    devices(),
  ] as const;
}

// Without a running host, a task's call comes back stopped, as every call made before start does.
function stoppedDispatch(): Promise<CallResult<unknown>> {
  return Promise.resolve({ kind: 'stopped' });
}

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

export type NixieOperations = OperationsOf<NixieFeatures>;

// The operations each role's client may name; any other is out of scope. Only the owner may forget
// a reminder, a message or a memory, read or interrupt the loop, or sign devices in. The assistant
// owns the notebook and may forget its own notes. Frozen, so no caller widens a grant at run time.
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
    'memory.notices',
    'memory.undo',
    'memory.recall',
    'memory.context',
    'memory.forget',
    'tasks.list',
    'tasks.stop',
    'tasks.forget',
    'tasks.schedule',
    'tasks.jobs',
    'tasks.unschedule',
    'tasks.forget-job',
    'loop.interrupt',
    'loop.transcript',
    'devices.issue-code',
    'devices.enrol',
    'devices.check',
    'devices.list',
    'devices.revoke',
    'devices.sign-out',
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
    'tasks.start',
    'tasks.list',
    'tasks.stop',
    'tasks.runnable',
    'tasks.inbox',
    'tasks.schedule',
    'tasks.jobs',
    'tasks.unschedule',
    'tasks.message',
    'tasks.send',
    'time.now',
    'skills.read',
    'skills.list',
    'skills.write',
    'skills.edit',
    'skills.retire',
  ] as const),
}) satisfies Readonly<Record<'owner' | 'assistant', readonly (keyof NixieOperations)[]>>;

export type NixieGrant = (typeof nixieGrants)[keyof typeof nixieGrants][number];

type AssistantGrant = (typeof nixieGrants.assistant)[number];

// What the operator's host commands may call, as the owner. No role's grant names it, so the API,
// which calls with the owner's grant, can't reach it.
export const nixieHostGrant = Object.freeze([
  'devices.issue-operator-code',
] as const) satisfies readonly (keyof NixieOperations)[];

export type NixieHostGrant = (typeof nixieHostGrant)[number];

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
  'tasks.start': ['write'],
  'tasks.list': ['read'],
  'tasks.stop': ['write'],
  'tasks.runnable': null,
  'tasks.inbox': null,
  'tasks.schedule': ['schedule'],
  'tasks.jobs': ['read'],
  'tasks.unschedule': ['schedule'],
  'tasks.message': ['write'],
  'tasks.send': ['write'],
  'time.now': ['read'],
  'skills.read': ['read'],
  'skills.list': null,
  'skills.write': ['write'],
  'skills.edit': ['write'],
  'skills.retire': ['write'],
} as const) satisfies Readonly<Record<AssistantGrant, readonly Effect[] | null>>;

export type CardReader = Client<
  Pick<NixieOperations, 'conversation.read' | 'reminders.list' | 'notebook.read'>
>;

// A held call's card, from its feature, read through the owner's client so it shows only what the
// owner may see. A policy that holds or denies conversation.read, reminders.list or notebook.read
// records a hold or a denial each time the approvals list is read, so a policy should allow them.
export function presentNixieHold(hold: Hold, owner: CardReader): Promise<CallCard | null> {
  const [feature] = hold.operation.split('.');

  return match(feature)
    .with('conversation', () =>
      presentConversationCall(hold.operation, hold.input, (name, input) => owner.call(name, input)),
    )
    .with('reminders', () =>
      presentReminderCall(hold.operation, hold.input, (name, input) => owner.call(name, input)),
    )
    .with('notebook', () =>
      presentNotebookCall(hold.operation, hold.input, (name, input) => owner.call(name, input)),
    )
    .otherwise(() => Promise.resolve(null));
}
