import type { InputOf } from '@heynixie/contract';
import type { OutboxEntry } from './use-outbox.ts';

// Every send of one entry, retries too, posts the same input, so a message that arrives late still
// carries the time its writer sent it.
export function buildPostInput(entry: OutboxEntry): InputOf<'conversation.post'> {
  return {
    text: entry.text,
    key: entry.clientMessageID,
    zone: entry.zone,
    writtenAtMs: entry.writtenAtMs,
  };
}
