import { makeFenceSource, renderOutsideText } from '@heynixie/agent';
import { MOST_LINE_CHARS } from '../constants.ts';
import { readCallLines } from '../step/read-call-lines.ts';
import type { CallLine, CallStep } from '../step/types.ts';
import type { CallParts } from '../types.ts';
import { collectTranscript } from './collect-transcript.ts';

// The end of the call for its summary, or null when nobody spoke and no tool gave anything back.
export async function readTranscript(
  parts: Pick<CallParts, 'options'>,
  step: CallStep,
): Promise<ReturnType<typeof collectTranscript> | null> {
  const lines = await readCallLines(parts, step);

  if (lines.every((line) => line.who === 'news')) {
    return null;
  }

  return step.commit((tx) => {
    const newFence = makeFenceSource(tx.newID);

    return Promise.resolve(collectTranscript(lines.map((line) => cutLine(line, newFence))));
  });
}

// The start of a long line. The cut can take off the mark at the end of words from outside, so what is
// left of a tool result or of news is marked as a whole.
function cutLine(line: CallLine, newFence: () => string): CallLine {
  if (line.text.length <= MOST_LINE_CHARS) {
    return line;
  }

  const start = line.text.slice(0, MOST_LINE_CHARS);
  const isSpoken = line.who === 'caller' || line.who === 'you';

  return { ...line, text: isSpoken ? start : renderOutsideText(start, newFence()) };
}
