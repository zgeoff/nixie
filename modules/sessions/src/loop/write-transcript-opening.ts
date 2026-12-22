import { modelRequestStartedCodec } from '@heynixie/models';
import type { SessionStart } from '../types';
import type { OpeningDefinitions } from './build-transcript-opened';
import { collectTranscript } from './collect-transcript';
import { collectTurnRecords } from './collect-turn-records';
import { hashText } from './hash-text';
import { hashTools } from './hash-tools';
import { pickCarriedOpening } from './pick-carried-opening';
import { pickOpeningReason } from './pick-opening-reason';
import type { LoopStep } from './types';
import { writeOpening } from './write-opening';

// Writes an opening record when the thread needs one, and gives how that transcript started, or
// null when the step goes on with the transcript it has.
export function writeTranscriptOpening(
  loop: LoopStep,
  sent: OpeningDefinitions,
): Promise<SessionStart | null> {
  const run = loop.step.run;
  const turn = collectTurnRecords(loop.records);

  const reason = pickOpeningReason(loop.records, {
    isTurnStart: !turn.some((record) => record.kind === modelRequestStartedCodec.kind),
    systemHash: hashText(sent.system),
    toolsHash: hashTools(sent.tools),
    model: run.model.model,
    profile: run.model.profile,
    nowMs: run.context.clock.now(),
    expireAfterMs: loop.loop.expireAfterMs,
  });

  if (reason === null) {
    return Promise.resolve(null);
  }

  // A rebuild inside a turn keeps the prompt and tools of the transcript it replaces.
  const definitions =
    reason.reason === 'overflow' ? pickCarriedOpening(collectTranscript(loop.records)) : sent;

  return writeOpening(loop, reason, definitions);
}
