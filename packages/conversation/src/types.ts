import type { Feature, Operation, Ref, WriteTx } from '@heynixie/core';

// A sender declares the same shapes structurally, so neither package imports the other. The app
// wires them with `inbox.receiveFrom('<sender>')`.
export type Received =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

export interface ReceivedItem {
  // Stable per item and sender. A repeat of the same key from the same sender posts nothing.
  readonly key: string;
  readonly text: string;

  // The record the text is copied from verbatim. Erasing that record erases this message too.
  readonly source?: Ref;
}

export type Receive = (tx: WriteTx, item: ReceivedItem) => Received;

export type MessageAuthor =
  | { readonly kind: 'actor'; readonly actorID: string }
  | { readonly kind: 'sender'; readonly sender: string };

export type ConversationMessage =
  | {
      readonly messageID: string;
      readonly atMs: number;
      readonly author: MessageAuthor;
      readonly state: 'present';
      readonly text: string;
    }
  | {
      readonly messageID: string;
      readonly atMs: number;
      readonly author: MessageAuthor;
      readonly state: 'forgotten';
    }
  | {
      // The sealed text would not open. The message is reported, never dropped.
      readonly messageID: string;
      readonly atMs: number;
      readonly author: MessageAuthor;
      readonly state: 'damaged';
      readonly detail: string;
    };

export interface PostInput {
  readonly text: string;
}

export interface Posted {
  readonly messageID: string;
}

// Messages come in order. Pass the last message ID of one page as afterMessageID to get the next.
export interface ReadInput {
  readonly afterMessageID?: string;
  readonly limit?: number;
}

export interface ForgetInput {
  readonly messageID: string;
}

// A record a forgotten message copied. Forgetting the message leaves the record itself untouched.
// sender is the name the app gave the receiver that delivered the copy.
export interface MessageSource {
  readonly sender: string;
  readonly type: string;
  readonly id: string;
}

export type Forgotten =
  | { readonly kind: 'forgotten'; readonly sources: readonly MessageSource[] }
  | { readonly kind: 'already-forgotten' }
  | { readonly kind: 'not-found' };

export interface ConversationOperations {
  readonly 'conversation.post': Operation<PostInput, Posted>;
  readonly 'conversation.read': Operation<ReadInput, readonly ConversationMessage[]>;
  readonly 'conversation.forget': Operation<ForgetInput, Forgotten>;
}

export interface Conversation extends Feature<ConversationOperations> {
  // Returns a receiver that posts each item as a message from `sender`, inside the caller's
  // transaction, so the message commits or rolls back with the caller's own writes.
  readonly receiveFrom: (sender: string) => Receive;

  // The time of the actor's newest message, or null when it has posted none, read in the caller's
  // transaction.
  readonly readLastMessageAtMs: (tx: Pick<WriteTx, 'get'>, actorID: string) => number | null;
}

// Sealed under the event's own key, and destroyed when the message is forgotten.
export interface MessagePayload {
  readonly text: string;
}

// Kept in the clear after erasure. It holds the sender's name and a keyed fingerprint of its key, never words.
export interface ReceivedOpen {
  readonly sender: string;
  readonly keyDigest: string;
}

export interface MessageRow {
  readonly message_id: string;
  readonly event_id: string;
  readonly seq: number;
  readonly at_ms: number;
  readonly author_kind: string;
  readonly author: string;
  readonly forgotten: boolean;
  readonly context_id: string | null;
}

export type OpenedText =
  | { readonly kind: 'present'; readonly text: string }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };
