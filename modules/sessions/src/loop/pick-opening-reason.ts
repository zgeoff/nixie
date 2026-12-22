import type { LogRecord } from '@heynixie/log/records';
import {
  modelSessionInvalidatedCodec,
  modelTranscriptOpenedCodec,
  transcriptKeyKinds,
} from '@heynixie/models';
import { pickOverflow } from './pick-overflow';

export interface OpeningFacts {
  // true when the turn has sent no request yet
  readonly isTurnStart: boolean;
  readonly systemHash: string;
  readonly toolsHash: string;
  readonly model: string;
  readonly profile: string;
  readonly nowMs: number;

  // the age past which the expiry sweep takes a result, which a transcript may hold a copy of
  readonly expireAfterMs: number;
}

export interface OpeningReason {
  readonly reason: 'first' | 'forget' | 'age' | 'definitions' | 'profile' | 'overflow';

  // true when a forget or an overflow asks for the opening, so a rebuild notice goes with it
  readonly isNotice: boolean;
}

// Takes the thread's records back to its newest opening, in sequence order. A forget or an overflow
// asks for a notice, the removal of an ended task's keys never; a lost key is an uncommitted forget.
// An opening past the expiry age gives way at any step, after an overflow's rebuild.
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

  if (hasShreddedTranscript(records, opening.sequence)) {
    return { reason: 'forget', isNotice: true };
  }

  const overflow = pickOverflow(records);

  // An overflow that asks for a rebuild comes before the expiry, so the rebuild shows in the log and
  // carries the turn's inputs.
  if (overflow === 'rebuild') {
    return { reason: 'overflow', isNotice: true };
  }

  if (facts.nowMs - opening.recordedAt.getTime() > facts.expireAfterMs) {
    return { reason: 'age', isNotice: false };
  }

  // A turn that waits for you to choose a larger model must see the choice, though it is mid-turn.
  if (!facts.isTurnStart && overflow !== 'wait') {
    return null;
  }

  const opened = modelTranscriptOpenedCodec.decode(opening.payload);

  // inside a turn, a tool search can change the tools, so only the turn's start compares them
  const isDefinitionsChanged =
    opened.systemHash !== facts.systemHash || opened.toolsHash !== facts.toolsHash;

  if (facts.isTurnStart && isDefinitionsChanged) {
    return { reason: 'definitions', isNotice: false };
  }

  if (opened.model !== facts.model || opened.profile !== facts.profile) {
    return { reason: 'profile', isNotice: false };
  }

  return null;
}

const keyKinds: ReadonlySet<string> = new Set(transcriptKeyKinds);

function hasShreddedTranscript(records: readonly LogRecord[], opening: number): boolean {
  return records.some(
    (record) =>
      record.sequence >= opening &&
      keyKinds.has(record.kind) &&
      record.erasable.status === 'shredded',
  );
}
