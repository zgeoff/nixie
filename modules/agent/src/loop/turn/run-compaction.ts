import type { ModelRequest, RequestEnded } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { toBlockID } from '../render/to-block-id.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { EventParts } from './append-loop-event.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectAnswerText } from './build-model-request.ts';
import { probeRequestLost } from './probe-request-lost.ts';
import { readModelRequest } from './read-model-request.ts';
import { renderCompactionInstruction } from './render-compaction-instruction.ts';
import { runModelRequest } from './run-model-request.ts';
import { runRenewal } from './run-renewal.ts';
import { runTooLargeEnd } from './run-too-large-end.ts';
import type { Moved, SentIDs, StepRun } from './types.ts';
import { writeForgottenAnswer } from './write-forgotten-answer.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';

export interface AskedSummary {
  readonly turnID: string;

  // The tokens of the transcript, or null when its provider reported none.
  readonly contextTokens: number | null;
}

// Sends the transcript with the summary instruction after it. A summary is text the model wrote,
// so it copies nothing and a forget leaves it alone. A failed request or an answer that is no
// summary leaves the transcript as it is. The turn's wakes stay out, as v1 left its clock out.
export async function runCompaction(run: StepRun, asked: AskedSummary): Promise<Moved> {
  const turnID = asked.turnID;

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
  const words = pickSummaryWords(settings.summaryTokens);

  const body = await run.runtime.readCompactionBody(words);

  const sentIDs: SentIDs = { ...built.sentIDs, quoted: body?.sources ?? [] };

  const instruction = renderCompactionInstruction({
    body: body?.text ?? null,
    words,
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
    { request, sentIDs },
    { purpose: 'compaction', cutBy: null },
  );

  if (sent.kind === 'refused') {
    return { blockedBy: sent.wait };
  }

  if (sent.kind === 'too-large') {
    return runTooLargeEnd(run, turnID, sent);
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
    error: isSummary ? null : 'unknown',
    usage: sent.event.usage ?? null,
    isFree: false,
  };

  const isKept = await run.ctx.write(async (tx) => {
    const isLost = await probeRequestLost(tx, run, sentIDs);

    // A summary could repeat what was forgotten, so none is kept, and the next step asks again.
    if (isLost) {
      await writeForgottenAnswer(tx, run, ended);

      return false;
    }

    const kind = isSummary ? LOOP_KINDS.compacted : LOOP_KINDS.requestEnded;

    const parts = isSummary
      ? buildCompacted(ended, summary, { ...asked, zone: run.runtime.timeZone })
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

// About 0.7 words to a token keeps a summary under its token target.
function pickSummaryWords(summaryTokens: number): number {
  return Math.max(50, Math.round((summaryTokens * 0.7) / 50) * 50);
}

interface CompactedAt extends Pick<AskedSummary, 'contextTokens'> {
  readonly zone: string;
}

function buildCompacted(ended: RequestEnded, summary: string, at: CompactedAt): EventParts {
  return {
    clear: {
      turnID: ended.turnID,
      requestID: ended.requestID,
      zone: at.zone,
      cause: 'threshold',
      ...(at.contextTokens === null ? {} : { tokensBefore: at.contextTokens }),
    },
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
