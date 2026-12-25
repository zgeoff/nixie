import type { ReadTx } from '@heynixie/kernel';
import { CONTEXT_LINES } from '../constants.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { pickContext } from './pick-context.ts';
import type { ContextLine } from './pick-context.ts';
import { readLineWords } from './read-line-words.ts';

// The last lines of the call, without those that were cut short, because nobody knows how much of them
// was heard.
export async function readContext(
  tx: Pick<ReadTx<CallsScope>, 'wired'>,
  parts: Pick<CallParts, 'options' | 'threads'>,
  threadID: string,
): Promise<ReturnType<typeof pickContext>> {
  const messages = await parts.threads.readRecord(tx.wired, threadID, {
    isNewest: true,
    limit: CONTEXT_LINES,
  });

  const lines: ContextLine[] = [];

  for (const message of messages) {
    const line =
      message.isCutShort === true ? null : await readLineWords(parts, tx.wired, message, threadID);

    if (line !== null) {
      lines.push({ ...line, messageID: message.id });
    }
  }

  return pickContext(lines);
}
