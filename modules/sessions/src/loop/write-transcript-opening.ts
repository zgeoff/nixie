import type { LogRecord } from '@heynixie/log/records';
import {
  modelRequestStartedCodec,
  modelTranscriptOpenedCodec,
  removeTranscriptKeys,
  serializeInput,
} from '@heynixie/models';
import type { SessionStart } from '../types';
import type { OpeningDefinitions } from './build-transcript-opened';
import { collectTurnRecords } from './collect-turn-records';
import { hashText } from './hash-text';
import { pickOpeningReason } from './pick-opening-reason';
import type { LoopStep } from './types';
import { writeOpening } from './write-opening';

// Writes an opening record when the thread needs one, and gives how that transcript started, or
// null when the step goes on with the transcript it has.
export async function writeTranscriptOpening(
  loop: LoopStep,
  sent: OpeningDefinitions,
): Promise<SessionStart | null> {
  const run = loop.step.run;
  const turn = collectTurnRecords(loop.records);

  const reason = pickOpeningReason(loop.records, {
    isTurnStart: !turn.some((record) => record.kind === modelRequestStartedCodec.kind),
    systemHash: hashText(sent.system),
    toolsHash: hashText(serializeInput(sent.tools)),
    model: run.model.model,
    profile: run.model.profile,
    nowMs: run.context.clock.now(),
    expireAfterMs: loop.loop.expireAfterMs,
  });

  if (reason !== null) {
    return writeOpening(loop, reason, sent);
  }

  await removeKeysBeforeUnsentOpening(loop);

  return null;
}

// A kill between an opening's commit and the removal of the keys before it leaves those keys
// readable. No request has gone since such an opening, so the step removes them again.
async function removeKeysBeforeUnsentOpening(loop: LoopStep): Promise<void> {
  const opening = pickUnsentOpening(loop.records);

  if (opening !== null) {
    await removeTranscriptKeys(loop.step.run.context.log, loop.step.input.taskID, opening);
  }
}

// the sequence of the newest opening when no request followed it
function pickUnsentOpening(records: readonly LogRecord[]): number | null {
  const opening = records.findLast((record) => record.kind === modelTranscriptOpenedCodec.kind);

  if (opening === undefined) {
    return null;
  }

  const isSent = records.some(
    (record) => record.kind === modelRequestStartedCodec.kind && record.sequence > opening.sequence,
  );

  return isSent ? null : opening.sequence;
}
