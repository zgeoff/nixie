import type { AgentReads, IdleWake } from '@heynixie/agent';
import type {
  ActionID,
  ActionWork,
  FeatureKit,
  Scope,
  SubjectRef,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import type { Message } from '@heynixie/threads';
import type { ReadZone } from '@heynixie/timers';

interface SummarySize {
  readonly words: number;
}

export interface CreateConversationOptions {
  // The system prompt, read as each step begins.
  readonly renderSystem: (wired: WiredRead) => Promise<string>;

  // The user's configured name, such as your human.
  readonly ownerName: string;

  // The user's IANA zone now, which a window with a quiet time is in.
  readonly readZone: ReadZone;

  // The time that a wait an import sets counts from, so a window that already had its firing in the
  // earlier system has none now, or null for any other wait. A running nixie leaves it out.
  readonly readCarriedAfterMs?: () => number | null;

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

  // What an action works for, and whether it ended.
  readonly readActionWork: WiredReadPort<[actionID: ActionID], ActionWork | null>;

  // Whether the assistant reads a line when the user forgets a message.
  readonly tellsForgets: boolean;

  // The words that ask for a summary of about so many words. Left out, the agent's own.
  readonly renderCompaction?: (wired: WiredRead, summary: SummarySize) => Promise<string>;

  // Wakes a conversation that sat idle, whose turn may then end with nothing said.
  readonly idleWake?: IdleWake;
}

export interface ChatTables {
  // The timer of each wait for a quiet conversation, which comes when its window may be quiet, and at
  // least each hour. Nothing up to after_ms counts, such as a window that had its firing.
  conversation_quiet: { wait_id: string; timer_key: string; after_ms: number };

  // Each send that the user stopped before it went.
  conversation_stopped: { send_id: string; action_id: string };
}

export interface ChatScope extends Scope {
  readonly name: 'conversation';
  readonly tables: ChatTables;
  readonly subjects: 'conversation.window' | 'conversation.stop';
}

export type ChatKit = FeatureKit<ChatScope>;
