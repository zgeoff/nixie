import type { TurnFailure } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { isLimitKill } from './is-limit-kill.ts';
import { isOmittedTurn } from './is-omitted-turn.ts';
import { pickOpenedScope } from './pick-opened-scope.ts';
import { isFailedCompaction } from './pick-step.ts';
import type { FailureReason, TurnEnd } from './pick-step.ts';
import { readPayloads } from './read-payloads.ts';
import { renderTurnFailure } from './render-turn-failure.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';

// A failed turn tells the feature why, in the same transaction as its end, so it hears once. The feature
// tells its own reader, so the model never reads the failure as words that it said.
export async function writeTurnEnd(run: StepRun, turnID: string, end: TurnEnd): Promise<void> {
  const threadID = run.thread.threadID;
  const isSilent = end.outcome === 'finished' && end.silent === true;
  const failure = end.outcome === 'failed' ? await readFailure(run, turnID, end.reason) : null;

  await run.ctx.write(async (tx) => {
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
  run: StepRun,
  turnID: string,
  reason: FailureReason,
): Promise<TurnFailure> {
  const outOfMemory = reason.kind === 'unanswered' ? await readLimitKill(run, turnID) : null;

  // Nobody can write again to a thread that works for a run.
  const canWriteAgain = run.thread.step.isLasting;

  return {
    text: renderTurnFailure(reason, { outOfMemory, canWriteAgain }),
    lastError: outOfMemory === null ? await readLastError(run, turnID) : null,
  };
}

// The turn's last failed request in nixie's own words when the memory limit of its sandbox killed it.
async function readLimitKill(run: StepRun, turnID: string): Promise<string | null> {
  const last = run.records.findLast(
    (record) =>
      record.kind === 'request-ended' && record.turnID === turnID && !isFailedCompaction(record),
  );

  if (last?.kind !== 'request-ended' || last.error !== 'guest') {
    return null;
  }

  const detail = await readDetail(run, last);

  return detail !== null && isLimitKill(detail) ? detail : null;
}

const REQUEST_ENDED_KIND: ReadonlySet<LoopRecord['kind']> = new Set(['request-ended']);

async function readDetail(run: StepRun, ended: LoopRecord): Promise<string | null> {
  const payloads = await run.ctx.read((tx) => readPayloads(tx, [ended], REQUEST_ENDED_KIND));

  const opened = payloads.get(ended.eventID);
  const detail = opened?.kind === 'present' ? opened.payload['detail'] : undefined;

  return typeof detail === 'string' ? detail : null;
}

// The detail of the newest request that failed since the turn's last answer, because the answer ended
// any row of failures before it. A request that a restart cut has none.
async function readLastError(run: StepRun, turnID: string): Promise<string | null> {
  const answer = run.records.findLast((record) => record.kind === 'message');

  const last = run.records.findLast(
    (record) =>
      record.kind === 'request-ended' &&
      record.turnID === turnID &&
      record.seq > (answer?.seq ?? 0) &&
      record.error !== null &&
      !isFailedCompaction(record),
  );

  const detail = last === undefined ? null : await readDetail(run, last);

  return detail === '' ? null : detail;
}
