import type { ReadTx } from '@heynixie/kernel';
import type { QuotingText, TurnFailure } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readQuotedSubjects } from '../state/read-quoted-subjects.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { buildRecordTally } from './build-record-tally.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { isFailedCompaction } from './is-failed-compaction.ts';
import { isOmittedTurn } from './is-omitted-turn.ts';
import { pickOpenedScope } from './pick-opened-scope.ts';
import { pickPicturePlan } from './pick-picture-plan.ts';
import { pickSentRecords } from './pick-sent-records.ts';
import type { FailureReason, TurnEnd } from './pick-step.ts';
import { pickWords } from './pick-words.ts';
import { readPayloads } from './read-payloads.ts';
import { renderTurnFailure } from './render-turn-failure.ts';
import type { TurnFailureFacts } from './render-turn-failure.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';

// A failed turn tells the feature why, in the same transaction as its end, so it hears once. The feature
// tells its own reader, so the model never reads the failure as words that it said.
export async function writeTurnEnd(run: StepRun, turnID: string, end: TurnEnd): Promise<void> {
  const threadID = run.thread.threadID;
  const isSilent = end.outcome === 'finished' && end.silent === true;

  await run.ctx.write(async (tx) => {
    // In the same transaction, so a forget can't take the error between the read and the feature's copy.
    const failure =
      end.outcome === 'failed' ? await readFailure(tx, run, turnID, end.reason) : null;

    await appendLoopEvent(tx, threadID, LOOP_KINDS.turnEnded, {
      clear: {
        turnID,
        outcome: end.outcome,
        ...(end.outcome === 'failed' ? { reason: end.reason.kind } : {}),
        ...(isSilent ? { silent: true } : {}),
        ...(isSilent && isOmittedTurn(run.records, turnID) ? { omitted: true } : {}),
      },
      payload: {},
    });

    await run.thread.turnEnded?.(tx.wired, {
      turnID,
      outcome: end.outcome,
      ...(failure === null ? {} : { failure }),
      ...pickOpenedScope(run.records, turnID),
    });
  });

  sendUpdate(run.runtime, { kind: 'turn-ended', threadID, turnID, outcome: end.outcome });
}

async function readFailure(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  turnID: string,
  reason: FailureReason,
): Promise<TurnFailure> {
  const limitKill = reason.kind === 'unanswered' ? findLimitKill(run, turnID) : null;
  const outOfMemory = limitKill === null ? null : await readDetail(tx, limitKill);

  // Nobody can write again to a thread that works for a run.
  const canWriteAgain = run.thread.step.isLasting;

  return {
    text: renderTurnFailure(reason, {
      outOfMemory,
      canWriteAgain,
      pictures: pickHeldPictures(run),
    }),
    lastError: outOfMemory === null ? await readLastError(tx, run, turnID) : null,
  };
}

// The turn's last request when the memory limit of its sandbox killed it, whose detail is nixie's own
// words.
function findLimitKill(run: StepRun, turnID: string): LoopRecord | null {
  const last = run.records.findLast(
    (record) =>
      record.kind === 'request-ended' && record.turnID === turnID && !isFailedCompaction(record),
  );

  return last?.kind === 'request-ended' && last.error === 'out_of_memory' ? last : null;
}

const REQUEST_ENDED_KIND: ReadonlySet<LoopRecord['kind']> = new Set(['request-ended']);

async function readDetail(tx: ReadTx<LoopScope>, ended: LoopRecord): Promise<string | null> {
  const payloads = await readPayloads(tx, [ended], REQUEST_ENDED_KIND);

  return pickWords(LOOP_KINDS.requestEnded, payloads.get(ended.eventID))?.detail ?? null;
}

// The pictures of the request that the model refused, which the same records give again.
function pickHeldPictures(run: StepRun): TurnFailureFacts['pictures'] {
  const limit = run.runtime.files === null ? null : run.runtime.pictureLimit;
  const plan = pickPicturePlan(pickSentRecords(dropOmittedTurns(run.records)), limit);

  const count = run.records
    .filter((record) => plan.carried.has(record.eventID))
    .reduce((total, record) => total + buildRecordTally(record).count, 0);

  return limit === null || count === 0 ? null : { count, limit };
}

// The detail of the newest request that failed since the turn's last answer, because the answer ended
// any row of failures before it. A request that a restart cut has none.
async function readLastError(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  turnID: string,
): Promise<QuotingText | null> {
  const answer = run.records.findLast((record) => record.kind === 'message');

  const last = run.records.findLast(
    (record) =>
      record.kind === 'request-ended' &&
      record.turnID === turnID &&
      record.seq > (answer?.seq ?? 0) &&
      record.error !== null &&
      !isFailedCompaction(record),
  );

  if (last === undefined) {
    return null;
  }

  const detail = await readDetail(tx, last);

  if (detail === null || detail === '') {
    return null;
  }

  const sources = await readQuotedSubjects(tx, run.thread.threadID, {
    records: new Set([last.eventID]),
    files: [],
    quoted: [],
  });

  return { text: detail, sources };
}
