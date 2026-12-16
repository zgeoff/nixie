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
    };

export interface PostInput {
  readonly text: string;
}

export interface Posted {
  readonly messageID: string;
}

export type ReadInput = Readonly<Record<never, never>>;

export interface ForgetInput {
  readonly messageID: string;
}

export type Forgotten =
  | { readonly kind: 'forgotten' }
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
}

// Sealed under the event's own key, and destroyed when the message is forgotten.
export interface MessagePayload {
  readonly text: string;
}

// Kept in the clear after erasure. It holds the sender's name and a digest of its key, never words.
export interface ReceivedOpen {
  readonly sender: string;
  readonly keyDigest: string;
}

export interface MessageRow {
  readonly message_id: string;
  readonly at_ms: number;
  readonly author_kind: string;
  readonly author: string;
  readonly text: string | null;
}
