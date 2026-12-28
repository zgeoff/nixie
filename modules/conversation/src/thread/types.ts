import type { ModelThreads } from '@heynixie/agent';
import type { SubjectRef, UseLimit, WiredRead } from '@heynixie/kernel';
import type { Threads } from '@heynixie/threads';
import type { CHAT_MESSAGE_TYPES } from '../chat/chat-message-types.ts';
import type { ChatThread } from '../chat/operations/types.ts';
import type { CreateConversationOptions } from '../chat/types.ts';

export interface ModelSetting {
  readonly provider: string;
  readonly model: string;
  readonly effort?: string | undefined;
  readonly cacheFor?: 'minutes' | 'hour' | undefined;
  readonly upstream?: string | undefined;
}

interface ConversationDestination {
  // The public thread ID, or the conversation's own.
  readonly subject: string;
  readonly wake: boolean;
}

export interface ConversationInbox {
  readonly inboxID: string;

  // The public thread ID.
  readonly threadID: string;
  readonly membershipID: string;

  // null on the main chat.
  readonly assignmentID: string | null;
  readonly agentID: string;

  // The original inbox is a chat with no assignment.
  readonly kind: 'chat' | 'check';

  // A chat on a thread whose check has finished.
  readonly isFollowUp: boolean;
  readonly isBlind: boolean;
  readonly returnTo: ConversationDestination | null;

  // Where the final reply is posted for the user alone.
  readonly report: Pick<ConversationDestination, 'subject'> | null;

  // null takes the distribution's choice for the conversation.
  readonly model: ModelSetting | null;
}

export interface ConversationCaller {
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
}

// What named tools come to. No operation names a server's tool, so the only uses say which it is.
export interface ToolReach {
  readonly operations: readonly string[];
  readonly onlyUses: readonly UseLimit[];
}

export interface ThreadPorts {
  // Left out, a create or a change that names a model is refused.
  readonly checkModel?: (wired: WiredRead, asked: ModelSetting) => Promise<boolean>;

  // The operations behind tool names, with the only uses that a server's tool among them is held to,
  // or null when a name is unknown. Left out, a create that names a tool is refused.
  readonly findToolOperations?: (
    wired: WiredRead,
    tools: readonly string[],
  ) => Promise<ToolReach | null>;
}

export interface ThreadTables {
  conversation_threads: {
    thread_id: string;

    // The inbox whose agent started it, or null when the user did.
    creator_inbox_id: string | null;

    // The user's message that the creator was answering.
    origin_message_id: string | null;
    changed_seq: number;
  };
  conversation_memberships: {
    membership_id: string;
    thread_id: string;
    agent_id: string;

    // A ModelSetting as JSON.
    model: string | null;
  };
  conversation_inboxes: {
    inbox_id: string;
    thread_id: string;
    membership_id: string;
    assignment_id: string;
    kind: 'chat' | 'check';
    state: 'open' | 'finished' | 'failed' | 'stopped';
    continues_inbox_id: string | null;
    start_message_id: string | null;
    reply_message_id: string | null;
    return_inbox_id: string | null;
    return_wake: number;
    report_thread_id: string | null;
    is_blind: number;

    // The operations the run is narrowed to as a JSON list, or null for all the thread may.
    operations: string | null;

    // JSON: the only servers' tools it was given by name.
    only_uses: string;

    // Whether the turn under way has said its final words.
    has_final: number;

    // The newest message of the record that the history has looked at.
    linked_seq: number;
    opened_seq: number;
  };
  conversation_publications: {
    thread_id: string;
    message_id: string;

    // The inbox whose record holds the words.
    inbox_id: string;

    // The inbox that wrote it, or null for the user.
    sender_inbox_id: string | null;
    assignment_id: string | null;
    turn_id: string | null;

    // user: only the user reads it, such as a private report.
    audience: 'members' | 'user';
    seq: number;
  };
  conversation_readers: { thread_id: string; message_id: string; membership_id: string };
  conversation_deliveries: {
    // The published message.
    message_id: string;
    inbox_id: string;

    // The message as that inbox holds it.
    copy_message_id: string;
    sender_key: string;
    turn_id: string | null;
  };
  conversation_waits: { waiter_inbox_id: string; recipient_inbox_id: string };
}

export type InboxRow = ThreadTables['conversation_inboxes'];

export type ThreadRow = ThreadTables['conversation_threads'];

export type PublicationRow = ThreadTables['conversation_publications'];

// What the operations on threads run on.
export interface ThreadParts {
  readonly options: Pick<
    CreateConversationOptions,
    | 'readAgentID'
    | 'userIDs'
    | 'checkModel'
    | 'findToolOperations'
    | 'readDeviceName'
    | 'readToolUses'
    | 'wordForUser'
  >;
  readonly chat: Pick<
    ModelThreads,
    | 'open'
    | 'begin'
    | 'finish'
    | 'stop'
    | 'interrupt'
    | 'forgetMessage'
    | 'readRecord'
    | 'readWaiting'
    | 'countWaits'
    | 'readTurnState'
    | 'readAllowed'
  >;
  readonly messages: Pick<Threads<typeof CHAT_MESSAGE_TYPES>, 'deliver' | 'readDelivered'>;

  // The main chat, whose thread is opened by whatever needs it first.
  readonly main: Pick<ChatThread, 'open' | 'readMessages'>;
}

// Who asks: the user, the agent from one of its inboxes, or anything else.
export type Caller =
  | { readonly kind: 'user' }
  | { readonly kind: 'inbox'; readonly inbox: CallerInbox }

  // The agent from an inbox whose binding does not hold, which reaches nothing.
  | { readonly kind: 'unbound' }
  | { readonly kind: 'other' };

export interface CallerInbox {
  readonly inboxID: string;
  readonly membershipID: string;
  readonly threadID: string;
  readonly isBlind: boolean;

  // null on the main chat.
  readonly row: InboxRow | null;
}

export interface ThreadAccess {
  // Whether the caller may read the thread's publications that it is a reader of.
  readonly isReadable: boolean;

  // Whether the caller may post in it. An address to post to grants no read access.
  readonly isWritable: boolean;
}
