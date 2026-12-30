import type { RequestEnded } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { toBlockID } from '../render/to-block-id.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { EventParts } from './append-loop-event.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectAnswerText } from './collect-answer-text.ts';
import { collectCompactionRecords } from './collect-compaction-records.ts';
import { logSummaryFailure } from './log-summary-failure.ts';
import { readModelRequest } from './read-model-request.ts';
import { renderCompactionInstruction } from './render-compaction-instruction.ts';
import type { AnswerEvent } from './run-model-request.ts';
import { runModelRequest } from './run-model-request.ts';
import { runRenewal } from './run-renewal.ts';
import { runTooLargeEnd } from './run-too-large-end.ts';
import type { Moved, StepRun } from './types.ts';
import { writeModelMessage } from './write-model-message.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';

export interface AskedSummary {
  readonly turnID: string;

  // The tokens of the transcript, or null when its provider reported none.
  readonly contextTokens: number | null;
}

// Sends the transcript with the summary instruction after it. A forget of a message that the summary
// covers leaves the summary as it is. A failed request or an answer that is no summary leaves the
// transcript as it is. The new turn follows the summary, so omit it here.
export async function runCompaction(run: StepRun, asked: AskedSummary): Promise<Moved> {
  const turnID = asked.turnID;

  const first = run.records.find(
    (record) =>
      record.kind === 'request-started' &&
      record.turnID === turnID &&
      record.purpose === 'compaction',
  );

  const atMs = first?.atMs ?? run.ctx.atMs;
  const settings = run.runtime.settings;
  const words = pickSummaryWords(settings.summaryTokens);

  const body = await run.runtime.readCompactionBody(words);

  const instruction = renderCompactionInstruction({
    body,
    words,
    ownerName: run.runtime.ownerName,
    blockID: toBlockID(turnID),
    at: formatMessageTime(atMs, run.runtime.timeZone, atMs),
  });

  const built = await readModelRequest(
    {
      ...run,
      records: collectCompactionRecords(run.records, turnID),
    },
    undefined,
    { instruction, turnID },
  );

  if (built === null) {
    return runRenewal(run, 'definitions');
  }

  const request = built.request;

  const sent = await runModelRequest(
    run,
    turnID,
    { ...built, request },
    { purpose: 'compaction', cutBy: null },
  );

  if (sent.kind === 'refused') {
    return { blockedBy: sent.wait };
  }

  if (sent.kind === 'too-large') {
    run.ctx.log(
      'agent.summary_failed',
      {
        threadID: run.thread.threadID,
        turnID,
        error: 'request-too-large',
        bytes: sent.bytes,
        limitBytes: sent.limitBytes,
      },
      'warn',
    );

    return runTooLargeEnd(run, turnID, sent);
  }

  if (sent.kind === 'stopped') {
    return 'recheck';
  }

  if (sent.kind !== 'answer') {
    return 'continue';
  }

  const summary = collectAnswerText(sent.event.message);
  const hasCalls = sent.event.message.content.some((block) => block.type === 'tool-use');
  const usesTools = hasCalls && (sent.event.stop === 'tool_uses' || sent.event.stop === 'end');
  const isSummary = sent.event.stop === 'end' && !hasCalls && summary !== '';

  const ended: RequestEnded = {
    turnID,
    requestID: sent.requestID,
    startedAtMs: sent.startedAtMs,
    startedSeq: sent.startedSeq,
    sentTo: sent.sentTo,
    purpose: 'compaction',
    error: isSummary || usesTools ? null : 'unknown',
    usage: sent.event.usage ?? null,
    isFree: false,
  };

  if (usesTools) {
    await run.ctx.write(async (tx) => {
      await writeModelMessage(tx, run.thread.threadID, {
        turnID,
        requestID: sent.requestID,
        event: { ...sent.event, stop: 'tool_uses' },
        reply: null,
        isRepeat: false,
        live: run.runtime.liveToolResults,
      });

      await writeRequestVerdict(tx, run, ended);
    });

    return 'continue';
  }

  await run.ctx.write(async (tx) => {
    const kind = isSummary ? LOOP_KINDS.compacted : LOOP_KINDS.requestEnded;

    const parts = isSummary
      ? buildCompacted(ended, summary, { ...asked, zone: run.runtime.timeZone })
      : buildNoSummary(ended, sent.event, hasCalls);

    if (isSummary) {
      await run.runtime.guests.giveUp(tx.wired, request.cacheKey);
    }

    await appendLoopEvent(tx, run.thread.threadID, kind, parts);
    await writeRequestVerdict(tx, run, ended);
  });

  if (isSummary) {
    await run.runtime.guests.close();
  } else {
    logSummaryFailure(run, ended, {
      stop: sent.event.stop,
      hasCalls,
      ...(sent.event.maxTokens === undefined ? {} : { maxTokens: sent.event.maxTokens }),
    });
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

function buildNoSummary(ended: RequestEnded, event: AnswerEvent, hasCalls: boolean): EventParts {
  return {
    clear: {
      turnID: ended.turnID,
      requestID: ended.requestID,
      purpose: 'compaction',
      outcome: 'failed',
      error: 'unknown',
      stop: event.stop,
      hasCalls,
      ...(event.maxTokens === undefined ? {} : { maxTokens: event.maxTokens }),
      ...(ended.usage === null ? {} : { usage: { ...ended.usage } }),
    },
    payload: { detail: 'the compaction answer held no summary' },
  };
}
