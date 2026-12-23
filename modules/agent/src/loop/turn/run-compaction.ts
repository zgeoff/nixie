import type { ModelRequest, RequestEnded } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { toBlockID } from '../render/to-block-id.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { EventParts } from './append-loop-event.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectAnswerText } from './build-model-request.ts';
import { readHasLostWords } from './read-has-lost-words.ts';
import { readModelRequest } from './read-model-request.ts';
import { renderCompactionInstruction } from './render-compaction-instruction.ts';
import { runModelRequest } from './run-model-request.ts';
import { runRenewal } from './run-renewal.ts';
import type { Moved, StepRun } from './types.ts';
import { writeForgottenAnswer } from './write-forgotten-answer.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';

// Sends the transcript with the summary instruction after it. A summary is text the model wrote,
// so it copies nothing and a forget leaves it alone. A failed request or an answer that is no
// summary leaves the transcript as it is. The turn's wakes stay out, as v1 left its clock out.
export async function runCompaction(run: StepRun, turnID: string): Promise<Moved> {
  const built = await readModelRequest({
    ...run,
    records: run.records.filter(
      (record) => !(record.kind === 'input' && record.wake && record.turnID === turnID),
    ),
  });

  if (built === null) {
    return runRenewal(run, 'definitions');
  }

  const settings = run.runtime.settings;

  const instruction = renderCompactionInstruction({
    summaryTokens: settings.summaryTokens,
    ownerName: run.runtime.ownerName,
    blockID: toBlockID(turnID),
    at: formatMessageTime(run.ctx.atMs, run.runtime.timeZone, run.ctx.atMs),
  });

  const request: ModelRequest = {
    ...built.request,
    messages: [...built.request.messages, { role: 'user', text: instruction }],
  };

  const sent = await runModelRequest(
    run,
    turnID,
    { request, sentIDs: built.sentIDs },
    { purpose: 'compaction', cutBy: null },
  );

  if (sent.kind === 'refused') {
    return { blockedBy: sent.wait };
  }

  if (sent.kind === 'stopped') {
    return 'recheck';
  }

  if (sent.kind !== 'answer') {
    return 'continue';
  }

  const summary = collectAnswerText(sent.event.message);
  const isSummary = sent.event.stop === 'end' && summary !== '';

  const ended: RequestEnded = {
    turnID,
    requestID: sent.requestID,
    startedAtMs: sent.startedAtMs,
    startedSeq: sent.startedSeq,
    sentTo: sent.sentTo,
    purpose: 'compaction',
    error: null,
    usage: sent.event.usage ?? null,
    isFree: false,
  };

  const isKept = await run.ctx.write(async (tx) => {
    const hasLost = await readHasLostWords(tx, run, built.sentIDs);

    // A summary could repeat what was forgotten, so none is kept, and the next step asks again.
    if (hasLost) {
      await writeForgottenAnswer(tx, run, ended);

      return false;
    }

    const kind = isSummary ? LOOP_KINDS.compacted : LOOP_KINDS.requestEnded;

    const parts = isSummary
      ? buildCompacted(ended, summary, run.runtime.timeZone)
      : buildNoSummary(ended);

    if (isSummary) {
      await run.runtime.guests.giveUp(tx.wired, request.cacheKey);
    }

    await appendLoopEvent(tx, run.thread.threadID, kind, parts);
    await writeRequestVerdict(tx, run, ended);

    return isSummary;
  });

  if (isKept) {
    await run.runtime.guests.close();
  }

  return 'continue';
}

function buildCompacted(ended: RequestEnded, summary: string, zone: string): EventParts {
  return {
    clear: { turnID: ended.turnID, requestID: ended.requestID, zone },
    payload: { summary },
  };
}

function buildNoSummary(ended: RequestEnded): EventParts {
  return {
    clear: {
      turnID: ended.turnID,
      requestID: ended.requestID,
      purpose: 'compaction',
      outcome: 'failed',
      error: 'unknown',
    },
    payload: { detail: 'the compaction answer held no summary' },
  };
}
