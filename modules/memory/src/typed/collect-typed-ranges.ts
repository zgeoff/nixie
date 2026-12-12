import type { OwnerMessage } from '../owner/read-owner-messages';
import type { TextRange } from '../utils/collect-quoted-blocks';
import { collectQuotedBlocks } from '../utils/collect-quoted-blocks';

export function collectTypedRanges(
  message: Pick<OwnerMessage, 'text' | 'spans'>,
): readonly TextRange[] {
  const blocks = collectQuotedBlocks(message.text);
  const runs: TextRange[] = [];

  for (const span of message.spans.filter(
    (candidate) => candidate.source === 'typed' || candidate.source === 'unknown',
  )) {
    const last = runs.at(-1);

    if (last !== undefined && span.start <= last.end) {
      runs[runs.length - 1] = {
        start: last.start,
        end: Math.max(last.end, span.end),
      };
    } else {
      runs.push({ start: span.start, end: span.end });
    }
  }

  return runs.flatMap((run) => splitRun(run, blocks));
}

function splitRun(run: TextRange, blocks: readonly TextRange[]): readonly TextRange[] {
  const ranges: TextRange[] = [];
  let at = run.start;

  for (const block of blocks.filter((candidate) => candidate.start < run.end)) {
    if (block.start > at) {
      ranges.push({ start: at, end: block.start });
    }

    at = Math.max(at, block.end);
  }

  if (at < run.end) {
    ranges.push({ start: at, end: run.end });
  }

  return ranges;
}
