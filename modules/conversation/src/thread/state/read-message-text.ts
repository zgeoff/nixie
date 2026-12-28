import type { ModelThreads } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { pickMessageText } from '../../chat/operations/pick-message-text.ts';
import type { ChatScope } from '../../chat/types.ts';

interface RecordReader {
  readonly chat: Pick<ModelThreads, 'readRecord'>;
}

// The words of one message in an inbox's record, or null once they are gone.
export async function readMessageText(
  tx: ReadTx<ChatScope>,
  parts: RecordReader,
  inboxID: string,
  messageID: string,
): Promise<string | null> {
  const [message] = await parts.chat.readRecord(tx.wired, inboxID, { messageID, limit: 1 });

  if (message === undefined || message.state !== 'present') {
    return null;
  }

  return pickMessageText(message);
}
