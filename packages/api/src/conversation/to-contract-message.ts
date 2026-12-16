import type { Message } from '@heynixie/contract';
import type { Actor } from '@heynixie/core';
import type { PortMessage } from './port-schemas.ts';

// A delivered reply comes from the assistant sender; a posted message from an actor, named by role.
export function toContractMessage(message: PortMessage, actors: readonly Actor[]): Message {
  const head = { messageID: message.messageID, atMs: message.atMs, ...pickFrom(message, actors) };

  if (message.state === 'present') {
    const file = message.file;

    return {
      ...head,
      state: 'present',
      text: message.text,
      ...(file === undefined ? {} : { file }),
    };
  }

  return { ...head, state: message.state };
}

function pickFrom(
  message: PortMessage,
  actors: readonly Actor[],
): Pick<Message, 'from' | 'sender'> {
  const author = message.author;

  if (author.kind === 'sender') {
    return author.sender === 'assistant'
      ? { from: 'assistant' }
      : { from: 'sender', sender: author.sender };
  }

  const role = actors.find((actor) => actor.actorID === author.actorID)?.role;

  return { from: role === 'assistant' ? 'assistant' : 'owner' };
}
