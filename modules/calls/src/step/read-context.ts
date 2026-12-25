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
  const lines: ContextLine[] = [];
  let before: string | null = null;

  // Many messages hold no line, such as one that was cut short or forgotten, so it pages back for more.
  while (lines.length < CONTEXT_LINES) {
    const page: Awaited<ReturnType<typeof parts.threads.readRecord>> =
      await parts.threads.readRecord(tx.wired, threadID, {
        ...(before === null ? { isNewest: true } : { before }),
        limit: CONTEXT_LINES,
      });

    const found: ContextLine[] = [];

    for (const message of page) {
      const line =
        message.isCutShort === true
          ? null
          : await readLineWords(parts, tx.wired, message, threadID);

      if (line !== null) {
        found.push({ ...line, messageID: message.id });
      }
    }

    lines.unshift(...found);

    const [oldest] = page;

    if (oldest === undefined || page.length < CONTEXT_LINES) {
      break;
    }

    before = oldest.id;
  }

  return pickContext(lines.slice(-CONTEXT_LINES));
}
