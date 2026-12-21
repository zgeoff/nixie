import type {
  Deliver,
  IdleWake,
  Received,
  ResolveNoticeThread,
  Thread,
  ThreadInbox,
} from '@heynixie/agent';
import type { GiveFiles } from '@heynixie/files';
import type {
  Feature,
  FeatureKit,
  UntypedCapability,
  WiredPort,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import type { buildForgetMessage } from './operations/build-forget-message.ts';
import type { buildPostMessage } from './operations/build-post-message.ts';
import type { buildReadMessages } from './operations/build-read-messages.ts';

// The tables hold no words. A message's text stays sealed in its event, and conversation.read
// opens it from there.
export interface ConversationTables {
  conversation_messages: {
    message_id: string;
    event_id: string;
    seq: number;
    at_ms: number;
    author_kind: 'actor' | 'sender';
    author: string;

    // The short ID the kernel minted with the message, or null for one imported without it.
    short_id: string | null;
    forgotten: number;
  };

  // The records a received message copies, from its event's copies references.
  conversation_sources: { message_id: string; source_type: string; source_id: string };

  // Kept when a message is forgotten, so a sender's retry still gets its first receipt. The key is a
  // keyed fingerprint, so nobody without the key ring can test a guessed key against it.
  conversation_deliveries: { sender: string; key_digest: string; message_id: string };

  // Kept when a message is forgotten, so a retry of the same key still posts nothing.
  conversation_posts: { actor_id: string; key_digest: string; message_id: string };
}

export interface ConversationScope {
  readonly name: 'conversation';
  readonly tables: ConversationTables;
  readonly subjects: 'conversation.message' | 'conversation.context';
}

export type ConversationKit = FeatureKit<ConversationScope>;

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type ConversationOperations = {
  readonly 'conversation.post': ReturnType<typeof buildPostMessage>;
  readonly 'conversation.read': ReturnType<typeof buildReadMessages>;
  readonly 'conversation.forget': ReturnType<typeof buildForgetMessage>;
};

// The distribution decides these, as it does today: a thread may end silently when an idle wake
// can start its turn.
export interface ThreadOptions {
  readonly system?: string;
  readonly canEndSilently?: boolean;
  readonly idleWake?: IdleWake;

  // Each sender's system-message type as the model reads it, chosen by the distribution. A sender
  // missing from the map gets none, and the loop shows its own default.
  readonly messageTypes?: Readonly<Record<string, string>>;

  // Senders whose messages only the owner's conversation.read shows, such as a file the model sent.
  // The thread never reads them, so they start no turn.
  readonly ownerOnlySenders?: readonly string[];

  // What the model reads of a file a message holds, or null when the file has gone. A message's
  // files are left out of what the model reads when the distribution sets none.
  readonly readFile?: (wired: WiredRead, fileID: string) => Promise<ThreadFile | null>;
}

export interface ThreadFile {
  readonly shortID: string;
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: number;
}

export interface Conversation {
  readonly feature: Feature<ConversationScope, ConversationOperations>;

  // A sender's port into the conversation, in the sender's transaction, so the message commits or
  // rolls back with the sender's own writes.
  readonly deliverFrom: (sender: string) => Deliver & WiredPort<[item: ReceivedItem], Received>;

  // The conversation's thread as one inbox, for late notices.
  readonly threadInbox: (sender: string) => ThreadInbox;
  readonly resolveNoticeThread: ResolveNoticeThread;

  // The time of the actor's newest message, or null when it has posted none.
  readonly readLastMessageAtMs: WiredReadPort<[actorID: string], number | null>;

  // The conversation as the loop's thread. It acts through the capability and reads through a read
  // port, so a poll never becomes an action.
  readonly thread: (capability: UntypedCapability, options?: ThreadOptions) => Thread;
}

export interface ConversationOptions {
  // Senders whose messages only the loop's thread reads, such as notices worded for the model. The
  // owner's conversation.read leaves them out before it pages, so every page stays full.
  readonly threadOnlySenders?: readonly string[];

  // Hands the files a posted message holds to the conversation's thread. Without it, a post that
  // holds a file is refused.
  readonly giveFiles?: GiveFiles;
}

export interface MessageFile {
  readonly file: string;
  readonly name: string;
  readonly bytes: number;
  readonly mediaType: string;
}

export interface ReceivedItem {
  // Stable per item and sender. A repeat of the same key from the same sender posts nothing.
  readonly key: string;
  readonly text: string;

  // The record the text is copied from verbatim. Erasing that record erases this message too.
  readonly source?: { readonly type: string; readonly id: string };

  // A file the message refers to, sealed with the text. The text may be blank when a file is set.
  readonly file?: MessageFile;

  // Files the message holds, each named once, which the sending feature gives to the conversation's
  // thread. A feature may hand on only the files it saved. The text may be blank when one is set.
  readonly files?: readonly string[];
}

export type OpenedText =
  | {
      readonly kind: 'present';
      readonly text: string;
      readonly file?: MessageFile;

      // The IDs of the files a posted message holds.
      readonly files?: readonly string[];
    }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };
