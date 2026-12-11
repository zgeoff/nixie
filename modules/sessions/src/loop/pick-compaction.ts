import { isCompactionDue } from '@heynixie/compaction';
import type { LogRecord } from '@heynixie/log/records';
import {
  modelMessageCodec,
  modelRequestEndedCodec,
  modelTranscriptOpenedCodec,
} from '@heynixie/models';
import { collectTranscript } from './collect-transcript';
import { isTurnRequest } from './is-turn-request';
import { toContextTokens } from './to-context-tokens';

export interface CompactionFacts {
  // true while the turn holds no request with the purpose turn, so a compaction that a kill cut
  // before the turn's first request is tried again
  readonly isTurnStart: boolean;

  // the share of the window at which a transcript compacts
  readonly threshold: number;

  // the profile's context window, or null when it sets none
  readonly contextWindow: number | null;
}

// `contextSize` is the context of the transcript's newest answer, or null when it has none.
export type CompactionNeed =
  | {
      readonly kind: 'compact';
      readonly trigger: 'threshold' | 'overflow';
      readonly contextSize: number | null;
    }
  | { readonly kind: 'overflow_after_compaction' };

// Takes the thread's records back to its newest opening, in sequence order. An overflow on the first
// turn request of a transcript that a compaction opened is one a second summary would not shrink.
export function pickCompaction(
  records: readonly LogRecord[],
  facts: CompactionFacts,
): CompactionNeed | null {
  const transcript = collectTranscript(records);
  const [opening] = transcript;

  if (opening === undefined) {
    return null;
  }

  const contextSize = findContextSize(transcript);
  const turnRequests = transcript.filter((record) => isTurnRequest(record));
  const newest = turnRequests.at(-1);

  if (newest !== undefined && isOverflowed(transcript, newest.sequence)) {
    const reason = modelTranscriptOpenedCodec.decode(opening.payload).reason;

    return reason === 'compaction' && turnRequests.length === 1
      ? { kind: 'overflow_after_compaction' }
      : { kind: 'compact', trigger: 'overflow', contextSize };
  }

  if (!facts.isTurnStart || facts.contextWindow === null || contextSize === null) {
    return null;
  }

  const context = { size: contextSize, window: facts.contextWindow };

  return isCompactionDue(context, facts.threshold)
    ? { kind: 'compact', trigger: 'threshold', contextSize }
    : null;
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

function isOverflowed(transcript: readonly LogRecord[], request: number): boolean {
  return transcript.some((record) => {
    if (record.kind !== modelRequestEndedCodec.kind) {
      return false;
    }

    const ended = modelRequestEndedCodec.decode(record.payload);

    return ended.request === request && ended.error === 'overflow';
  });
}
