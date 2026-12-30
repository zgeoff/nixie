import { readToolLines } from '../state/read-tool-lines.ts';
import { toCallID } from '../state/to-call-id.ts';
import type { CallParts } from '../types.ts';
import { readLineWords } from './read-line-words.ts';
import type { CallLine, CallStep } from './types.ts';

const PAGE = 200;

interface PlacedLine {
  readonly seq: number;
  readonly line: CallLine;
}

// Everything that the call took in so far, oldest first: what was said, what came for it, and what
// came of its tools.
export async function readCallLines(
  parts: Pick<CallParts, 'options'>,
  step: Pick<CallStep, 'commit' | 'readPast' | 'thread'>,
): Promise<readonly CallLine[]> {
  const threadID = step.thread.id;
  const lines: PlacedLine[] = [];
  let after: string | null = null;

  for (;;) {
    const page: Awaited<ReturnType<CallStep['readPast']>> = await step.readPast(after, PAGE);

    const found = await step.commit(async (tx) => {
      const worded: PlacedLine[] = [];

      for (const message of page) {
        const words = await readLineWords(parts, tx.wired, message, threadID);

        if (words !== null) {
          worded.push({
            seq: message.seq,
            line: {
              ...words,
              isCutShort: message.isCutShort === true,
            },
          });
        }
      }

      return worded;
    });

    lines.push(...found);

    const newest = page.at(-1);

    if (newest === undefined || page.length < PAGE) {
      break;
    }

    after = newest.id;
  }

  const used = await step.commit((tx) => readToolLines(tx, toCallID(threadID)));

  lines.push(
    ...used.map((tool): PlacedLine => ({
      seq: tool.seq,
      line: {
        who: 'tool',
        text: tool.text,
        isCutShort: false,
      },
    })),
  );

  return lines.toSorted((left, right) => left.seq - right.seq).map((placed) => placed.line);
}
