import type { LogRecord } from '@heynixie/log/records';
import { modelSessionInvalidatedCodec, modelTranscriptOpenedCodec } from '@heynixie/models';

export interface OpeningFacts {
  // true when the turn has sent no request yet
  readonly isTurnStart: boolean;
  readonly systemHash: string;
  readonly toolsHash: string;
  readonly model: string;
  readonly profile: string;
}

export interface OpeningReason {
  readonly reason: 'first' | 'forget' | 'definitions' | 'profile';

  // true when a forget wrote the invalidation the opening answers, so a rebuild notice goes with it
  readonly isNotice: boolean;
}

// Takes the thread's records back to its newest opening, in sequence order, and gives the reason
// for a new opening, or null when the newest one stands. An invalidation that the removal of an
// ended task's keys wrote opens a transcript with no notice; one with no scope came from a forget.
export function pickOpeningReason(
  records: readonly LogRecord[],
  facts: OpeningFacts,
): OpeningReason | null {
  const opening = records.findLast((record) => record.kind === modelTranscriptOpenedCodec.kind);

  if (opening === undefined) {
    return { reason: 'first', isNotice: false };
  }

  const invalidation = records.findLast(
    (record) =>
      record.kind === modelSessionInvalidatedCodec.kind && record.sequence > opening.sequence,
  );

  if (invalidation !== undefined) {
    const scope = modelSessionInvalidatedCodec.decode(invalidation.payload).scope;

    return { reason: 'forget', isNotice: scope !== 'task_end' };
  }

  if (!facts.isTurnStart) {
    return null;
  }

  const opened = modelTranscriptOpenedCodec.decode(opening.payload);

  if (opened.systemHash !== facts.systemHash || opened.toolsHash !== facts.toolsHash) {
    return { reason: 'definitions', isNotice: false };
  }

  if (opened.model !== facts.model || opened.profile !== facts.profile) {
    return { reason: 'profile', isNotice: false };
  }

  return null;
}
