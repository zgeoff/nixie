import type { IdleWake } from '@heynixie/agent';
import type { Feature, SubjectRef, WiredReadPort } from '@heynixie/kernel';
import type { buildForgetMessage } from './operations/build-forget-message.ts';
import type { buildPostMessage } from './operations/build-post-message.ts';
import type { buildReadMessages } from './operations/build-read-messages.ts';

export interface ConversationScope {
  readonly name: 'conversation';

  // The messages are the thread's own record, so the conversation keeps no table.
  readonly tables: object;
  readonly subjects: 'conversation.context';
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type ConversationOperations = {
  readonly 'conversation.post': ReturnType<typeof buildPostMessage>;
  readonly 'conversation.read': ReturnType<typeof buildReadMessages>;
  readonly 'conversation.forget': ReturnType<typeof buildForgetMessage>;
};

export interface ConversationOptions {
  // The system prompt, read as each step begins.
  readonly system: () => Promise<string>;
  readonly idleWake?: IdleWake;

  // Names where a posted message came from, such as a device, from the cause of the post. The message
  // keeps the name as it was then.
  readonly readSessionLabel?: WiredReadPort<[cause: readonly SubjectRef[]], string | null>;
}

export interface Conversation {
  readonly feature: Feature<ConversationScope, ConversationOperations>;

  // When the user last wrote, or null when they never have. A forgotten message still counts.
  readonly readLastUserMessageAtMs: WiredReadPort<[], number | null>;
}
