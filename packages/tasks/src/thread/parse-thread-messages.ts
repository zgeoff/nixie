import { isRecord } from '@zgeoff/std';
import type { ThreadMessage } from '../types.ts';

// The messages of a tasks.inbox answer, which reaches the thread as untyped call output. null when
// the answer holds no message list, as for an ended task.
export function parseThreadMessages(value: unknown): ThreadMessage[] | null {
  const messages = isRecord(value) ? value['messages'] : undefined;

  if (!Array.isArray(messages)) {
    return null;
  }

  return messages.flatMap((message: unknown): ThreadMessage[] => {
    if (!isRecord(message)) {
      return [];
    }

    const messageID = message['messageID'];
    const from = message['from'];
    const sender = message['sender'];
    const atMs = message['atMs'];
    const text = message['text'];
    const source = message['source'];

    if (
      typeof messageID !== 'string' ||
      typeof atMs !== 'number' ||
      (text !== null && typeof text !== 'string') ||
      !isRecord(source) ||
      typeof source['type'] !== 'string' ||
      typeof source['id'] !== 'string'
    ) {
      return [];
    }

    const base = { messageID, atMs, text, source: { type: source['type'], id: source['id'] } };

    return from === 'sender' && typeof sender === 'string'
      ? [{ ...base, from: 'sender', sender }]
      : [{ ...base, from: 'owner' }];
  });
}
