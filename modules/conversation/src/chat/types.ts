import type { AgentReads, IdleWake, SummaryTarget } from '@heynixie/agent';
import type { FeatureKit, Scope, SubjectRef, WiredRead } from '@heynixie/kernel';
import type { Message } from '@heynixie/threads';
import type { ReadZone } from '@heynixie/timers';
import type { ConversationInbox, ThreadPorts, ThreadTables } from '../thread/types.ts';

export interface CreateConversationOptions extends ThreadPorts {
  // The registry's ID of the original agent, which every thread runs as, or null when nothing binds
  // it. It is never an actor ID. Without it, no thread starts or takes a message and no agent reads one.
  readonly readAgentID: (wired: WiredRead) => Promise<string | null>;

  // The actor IDs whose actions are the user's own.
  readonly userIDs: readonly string[];

  // How many threads run at once, beside one more that the user wrote in. 4 when left out.
  readonly slots?: number;

  // The system prompt of one inbox, read as each step begins.
  readonly renderSystem: (wired: WiredRead, inbox: ConversationInbox) => Promise<string>;

  // The instructions that blind work needs all the same, such as how to treat what it is given. They
  // open its prompt in place of the session prompt, so put nothing personal in them. Left out, it
  // gets none.
  readonly renderBlindSystem?: (wired: WiredRead) => Promise<string>;

  // The part of that prompt that says who the assistant is, so a restart can say that it changed. Left
  // out, the assistant hears of no such change.
  readonly readPersona?: (wired: WiredRead, inbox: ConversationInbox) => Promise<string>;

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
  readonly wordForUser: (wired: WiredRead, message: Message) => Promise<string | null>;

  // The name of the device the user acts from, by the cause of their action, or null for none. Left
  // out, no message shows one.
  readonly readDeviceName?: (
    wired: WiredRead,
    cause: readonly SubjectRef[],
  ) => Promise<string | null>;

  // What the assistant did on a thread, past its summaries and fresh starts.
  readonly readToolUses: AgentReads['readToolUses'];

  // Wakes the main chat once it sat idle, whose turn may then end with nothing said. No other thread
  // takes it.
  readonly idleWake?: IdleWake;
}

export interface ChatTables extends ThreadTables {
  // The timer of each wait for a quiet conversation, which comes when its window may be quiet, and at
  // least each hour. Nothing up to after_ms counts, such as a window that had its firing.
  conversation_quiet: { wait_id: string; timer_key: string; after_ms: number };

  // Each send that the user stopped before it went.
  conversation_stopped: { send_id: string };
}

export interface ChatScope extends Scope {
  readonly name: 'conversation';
  readonly tables: ChatTables;
  readonly subjects:
    | 'conversation.window'
    | 'conversation.stop'
    | 'conversation.thread'
    | 'conversation.membership'
    | 'conversation.assignment';
}

export type ChatKit = FeatureKit<ChatScope>;
