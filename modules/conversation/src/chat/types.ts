import type { AgentReads, IdleWake, ModelThreadsOptions, SummaryTarget } from '@heynixie/agent';
import type { FeatureKit, Scope, SubjectRef, WiredRead } from '@heynixie/kernel';
import type { SettingsTables } from '@heynixie/settings';
import type { Message } from '@heynixie/threads';
import type { ReadZone } from '@heynixie/timers';
import type { OrdinaryOptions, OrdinaryTables } from '../ordinary/types.ts';
import type { ScheduleTables } from '../schedule/types.ts';

export interface CreateConversationOptions {
  readonly ordinary?: OrdinaryOptions;

  // The system prompt, read as each step begins.
  readonly renderSystem: (wired: WiredRead, inboxID: string) => Promise<string>;
  readonly readPrompt?: ModelThreadsOptions<ChatScope>['readPrompt'];

  // The part of that prompt that says who the assistant is, so a restart can say that it changed. Left
  // out, the assistant hears of no such change.
  readonly readPersona?: (wired: WiredRead) => Promise<string>;

  // The words that ask the model for a summary. Left out, the agent's own.
  readonly renderCompaction?: (
    wired: WiredRead,
    threadID: string,
    summary: SummaryTarget,
  ) => Promise<string>;

  // The user's configured name, such as your human.
  readonly ownerName: string;

  // The user's IANA zone now, which a window with a quiet time is in.
  readonly readZone: ReadZone;

  // Words a message that another feature sent, for the user's own view of the conversation. null when
  // nothing is left to read.
  readonly wordForUser: (
    wired: WiredRead,
    message: Message,
    inboxID?: string,
  ) => Promise<string | null>;

  // The name of the device the user acts from, by the cause of their action, or null for none. Left
  // out, no message shows one.
  readonly readDeviceName?: (
    wired: WiredRead,
    cause: readonly SubjectRef[],
  ) => Promise<string | null>;

  // What the assistant did on a thread, past its summaries and fresh starts.
  readonly readToolUses: AgentReads['readToolUses'];

  // Wakes a conversation that sat idle, whose turn may then end with nothing said.
  readonly idleWake?: IdleWake;
}

export type ChatTables = SettingsTables<'conversation', 'wake-limit'> &
  OrdinaryTables &
  ScheduleTables & {
    // The timer of each wait for a quiet conversation, which comes when its window may be quiet, and at
    // least each hour. Nothing up to after_ms counts, such as a window that had its firing.
    conversation_quiet: { wait_id: string; timer_key: string; after_ms: number };

    conversation_held_legacy_starts: { wait_id: string; reason: string };

    // Each send that the user stopped before it went.
    conversation_stopped: { send_id: string };
  };

export interface ChatScope extends Scope {
  readonly name: 'conversation';
  readonly tables: ChatTables;
  readonly subjects:
    | 'conversation.window'
    | 'conversation.stop'
    | 'conversation.thread'
    | 'conversation.message'
    | 'conversation.membership'
    | 'conversation.schedule'
    | 'conversation.wake-limit';
}

export type ChatKit = FeatureKit<ChatScope>;
