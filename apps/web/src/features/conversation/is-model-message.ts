import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import type { Message } from './types.ts';

// Whether the model wrote the words of a message: a reply of the assistant, or what another thread
// says of its own work, such as a task's report. nixie marks what came from outside in a message, so
// one that holds a mark isn't the model's alone. Every other message is an actor's or a feature's.
export function isModelMessage(message: Extract<Message, { state: 'present' }>): boolean {
  const author = message.author;

  if (author.kind !== 'sender' || author.isAbout === true) {
    return false;
  }

  const isFromThread = author.sender === 'assistant' || author.threadID !== undefined;

  return isFromThread && formatOutsideText(message.text) === message.text;
}
