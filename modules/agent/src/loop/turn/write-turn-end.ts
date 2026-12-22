import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { isMemoryKill } from './is-memory-kill.ts';
import { isOmittedTurn } from './is-omitted-turn.ts';
import { pickOpenedScope } from './pick-opened-scope.ts';
import { isFailedCompaction } from './pick-step.ts';
import type { FailureReason, TurnEnd } from './pick-step.ts';
import { readPayloads } from './read-payloads.ts';
import { renderTurnFailure } from './render-turn-failure.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';
import { writeReply } from './write-reply.ts';

// A failed turn tells the owner why, in the same transaction as its end, so the notice comes once.
export async function writeTurnEnd(run: StepRun, turnID: string, end: TurnEnd): Promise<void> {
  const threadID = run.thread.threadID;
  const isSilent = end.outcome === 'finished' && end.silent === true;
  const failure = end.outcome === 'failed' ? await readFailureText(run, turnID, end.reason) : null;

  await run.ctx.write(async (tx) => {
    if (failure !== null) {
      await writeReply(tx, run.thread, {
        key: `${turnID}:failed`,
        text: failure,
        final: true,
      });
    }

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
      ...pickOpenedScope(run.records, turnID),
    });
  });

  sendUpdate(run.runtime, { kind: 'turn-ended', threadID, turnID, outcome: end.outcome });
}

async function readFailureText(
  run: StepRun,
  turnID: string,
  reason: FailureReason,
): Promise<string> {
  const memoryKill = reason.kind === 'unanswered' ? await readMemoryKill(run, turnID) : null;

  return renderTurnFailure(reason, {
    memoryKill,
    contextWindow: run.runtime.settings.contextWindow,
  });
}

const REQUEST_ENDED_KIND: ReadonlySet<LoopRecord['kind']> = new Set(['request-ended']);

// The turn's last failed request in nixie's own words when the memory limit of its sandbox killed it.
async function readMemoryKill(run: StepRun, turnID: string): Promise<string | null> {
  const last = run.records.findLast(
    (record) =>
      record.kind === 'request-ended' && record.turnID === turnID && !isFailedCompaction(record),
  );

  if (last?.kind !== 'request-ended' || last.error !== 'guest') {
    return null;
  }

  const payloads = await run.ctx.read((tx) => readPayloads(tx, [last], REQUEST_ENDED_KIND));

  const opened = payloads.get(last.eventID);
  const detail = opened?.kind === 'present' ? opened.payload['detail'] : undefined;

  return typeof detail === 'string' && isMemoryKill(detail) ? detail : null;
}
