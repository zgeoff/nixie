import { isCompactionDue } from '@heynixie/compaction';
import type { LogRecord } from '@heynixie/log/records';
import { modelMessageCodec } from '@heynixie/models';
import { collectTranscript } from './collect-transcript';
import { pickOverflow } from './pick-overflow';
import { toContextTokens } from './to-context-tokens';

export interface CompactionFacts {
  // true while the turn holds no request with the purpose turn, so a compaction that a kill cut
  // before the turn's first request is tried again
  readonly isTurnStart: boolean;

  // the share of the window at which a transcript compacts
  readonly threshold: number;

  readonly contextWindow: number;
}

// `contextSize` is the context of the transcript's newest answer, or null when it has none.
export type CompactionNeed =
  | { readonly kind: 'compact'; readonly contextSize: number | null }
  | { readonly kind: 'overflow_after_compaction' };

// Takes the thread's records back to its newest opening, in sequence order. An overflow on the first
// turn request of a transcript that a compaction or a rebuild opened is one that another rebuild
// would not shrink. Any other overflow is the rebuild's to answer, so it asks for no compaction.
export function pickCompaction(
  records: readonly LogRecord[],
  facts: CompactionFacts,
): CompactionNeed | null {
  const transcript = collectTranscript(records);

  if (transcript.length === 0) {
    return null;
  }

  const overflow = pickOverflow(records);

  if (overflow === 'wait') {
    return { kind: 'overflow_after_compaction' };
  }

  if (overflow === 'rebuild') {
    return null;
  }

  const contextSize = findContextSize(transcript);

  if (!facts.isTurnStart || contextSize === null) {
    return null;
  }

  const context = { size: contextSize, window: facts.contextWindow };

  return isCompactionDue(context, facts.threshold) ? { kind: 'compact', contextSize } : null;
}

// A compaction's message comes before the opening it leads to, so every message of the transcript
// answers a turn request. A message whose guest reported no usage gives way to the newest one that
// reported some.
function findContextSize(transcript: readonly LogRecord[]): number | null {
  const usages = transcript.flatMap((record) => {
    if (record.kind !== modelMessageCodec.kind) {
      return [];
    }

    const usage = modelMessageCodec.decode(record.payload).usage;

    return usage === undefined ? [] : [usage];
  });

  const newest = usages.at(-1);

  return newest === undefined ? null : toContextTokens(newest);
}
