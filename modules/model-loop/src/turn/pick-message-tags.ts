import type { ThreadMessage } from '@heynixie/agent';

const SHORT_ID = /^[A-Za-z0-9_-]{1,32}$/u;
const MESSAGE_TYPE = /^[a-z][a-z0-9-]{0,31}$/u;

export interface MessageTags {
  readonly shortID?: string;
  readonly messageType?: string;
}

// The message's short ID and v1 type, for the input record's clear part, which holds no words: a
// value that is not a plain token is left out, and the message shows without it.
export function pickMessageTags(message: ThreadMessage): MessageTags {
  const shortID = message.shortID;
  const messageType = message.messageType;

  return {
    ...(shortID !== undefined && SHORT_ID.test(shortID) ? { shortID } : {}),
    ...(messageType !== undefined && MESSAGE_TYPE.test(messageType) ? { messageType } : {}),
  };
}
