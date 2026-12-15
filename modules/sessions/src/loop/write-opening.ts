import type { RecordInput } from '@heynixie/log/records';
import {
  buildModelEventRecord,
  modelSessionOpenedCodec,
  removeTranscriptKeys,
} from '@heynixie/models';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { SessionStart } from '../types';
import type { OpeningDefinitions } from './build-transcript-opened';
import { buildTranscriptOpened } from './build-transcript-opened';
import type { OpeningReason } from './pick-opening-reason';
import { readCarriedInputs } from './read-carried-inputs';
import { readOpeningMessages } from './read-opening-messages';
import type { LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeStepRecords } from './write-step-records';

// The opening record and the rebuild notice that a forget's invalidation or an overflow asks for
// share one transaction. The keys of the transcript records before the opening go after it. Gives how the
// transcript started, which the turn's input renders from.
export async function writeOpening(
  loop: LoopStep,
  reason: OpeningReason,
  sent: OpeningDefinitions,
): Promise<SessionStart> {
  const run = loop.step.run;
  const source = { definitions: run.context.definitions, model: run.model };
  const start = pickOpeningStart(loop, reason);

  // A transcript that replaces one inside a turn keeps the turn's earlier inbox inputs whole, which
  // the recent turns could only hold as bounded text.
  const carried =
    reason.reason === 'overflow' || reason.reason === 'profile'
      ? await readCarriedInputs(loop)
      : { inputs: [], firstRead: null };

  const options = carried.firstRead === null ? {} : { beforeSequence: carried.firstRead };

  const opening = await readOpeningMessages(loop, start, options);

  const definitions = run.getDefinitions();

  const notice: RecordInput[] = reason.isNotice
    ? [
        buildModelEventRecord(source, modelSessionOpenedCodec, {
          ...opening.record,
          kind: 'rebuild',
          reason: reason.reason === 'overflow' ? 'overflow' : 'forget',
          personaHash: definitions.personaHash,
          policyHash: definitions.policyHash,
        }),
      ]
    : [];

  const written = await writeStepRecords(loop, [
    buildTranscriptOpened(loop, {
      reason: reason.reason,
      summary: opening.record.summarySequence,
      surroundingsVersion: opening.record.status['surroundings'],
      sent,
      messages: opening.messages,
      sources: opening.sources,
    }),
    ...notice,
    ...carried.inputs,
  ]);

  const [record] = written ?? [];

  invariant(record !== undefined, 'the opening record was not written');

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.opening.stored');
  }

  await removeTranscriptKeys(run.context.log, loop.step.input.taskID, record.sequence);

  return start;
}

function pickOpeningStart(loop: LoopStep, reason: OpeningReason): SessionStart {
  return match(reason.reason)
    .with('first', (): SessionStart =>
      loop.step.marks.sessionKey === null
        ? { kind: 'first' }
        : { kind: 'rebuild', reason: 'lost', lostSessionID: null },
    )
    .with('forget', (): SessionStart => ({
      kind: 'rebuild',
      reason: 'forget',
      lostSessionID: null,
    }))
    .with('overflow', (): SessionStart => ({
      kind: 'rebuild',
      reason: 'overflow',
      lostSessionID: null,
    }))
    .with('age', 'definitions', 'profile', (): SessionStart => ({
      kind: 'rebuild',
      reason: 'lost',
      lostSessionID: null,
    }))
    .exhaustive();
}
