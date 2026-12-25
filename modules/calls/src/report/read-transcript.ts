import type { ReadTx } from '@heynixie/kernel';
import { TRANSCRIPT_CHARS } from '../constants.ts';
import type { ContextLine } from '../step/pick-context.ts';
import { readLineWords } from '../step/read-line-words.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { collectTranscript } from './collect-transcript.ts';

const PAGE = 100;

// Reads back from the newest message of the call until it has enough for the summary.
export async function readTranscript(
  tx: Pick<ReadTx<CallsScope>, 'wired'>,
  parts: Pick<CallParts, 'options' | 'threads'>,
  threadID: string,
): Promise<ReturnType<typeof collectTranscript>> {
  const lines: ContextLine[] = [];
  let chars = 0;
  let before: string | null = null;

  for (;;) {
    const page = await parts.threads.readRecord(tx.wired, threadID, {
      ...(before === null ? { isNewest: true as const } : { before }),
      limit: PAGE,
    });

    const found: ContextLine[] = [];

    for (const message of page) {
      const line = await readLineWords(parts, tx.wired, message, threadID);

      if (line !== null) {
        found.push({ ...line, messageID: message.id });

        chars += line.text.length;
      }
    }

    lines.unshift(...found);

    before = page[0]?.id ?? null;

    if (page.length < PAGE || before === null || chars >= TRANSCRIPT_CHARS) {
      return collectTranscript(lines);
    }
  }
}
