import { countTextTokens } from '@heynixie/compaction';
import type { LogRecord, RecordInput } from '@heynixie/log/records';
import {
  buildCallCost,
  buildModelRecord,
  modelSessionSummarizedCodec,
  modelTranscriptOpenedCodec,
  modelTurnEndedCodec,
} from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { MessageAnswer } from './build-message-record';
import { buildMessageRecord } from './build-message-record';
import type { OpeningDefinitions } from './build-transcript-opened';
import { buildTranscriptOpened } from './build-transcript-opened';
import { collectCallableTools } from './collect-callable-tools';
import { collectTranscript } from './collect-transcript';
import { pickOpeningTools } from './pick-opening-tools';
import { readOpeningMessages } from './read-opening-messages';
import type { LoopStep } from './types';
import { writeStepRecords } from './write-step-records';

// `request` is the sequence of the compaction's model.request_started
export interface CompactionAnswer extends MessageAnswer {
  readonly summary: string;
  readonly trigger: 'threshold' | 'overflow';
  readonly contextSize: number | null;
  readonly sent: OpeningDefinitions;
}

// The 3 records share one transaction. The summary holds the request's usage and dollars, which the
// turn's own sums leave out. Gives the opening's sequence, or null when another step ended the
// request first.
export async function writeCompactionRecords(
  loop: LoopStep,
  answer: CompactionAnswer,
): Promise<number | null> {
  const opening = await readOpeningMessages(loop, { kind: 'compaction' }, answer.summary);

  // each tool the superseded transcript could call, which the new opening loads from the start
  const callable = collectCallableTools(collectTranscript(loop.records));

  const written = await writeStepRecords(
    loop,
    [buildMessageRecord(loop, answer), buildSummaryRecord(loop, answer)],
    {
      openRequest: answer.request,
      after: (records) => [
        buildTranscriptOpened(loop, {
          reason: 'compaction',
          summary: getSummarySequence(records),
          sent: { ...answer.sent, tools: pickOpeningTools(answer.sent.tools, callable) },
          messages: opening.messages,
        }),
      ],
    },
  );

  if (written === null) {
    return null;
  }

  if (answer.frame.usage !== undefined) {
    await loop.step.run.onModelCall?.(answer.frame.usage);
  }

  const opened = written.find((record) => record.kind === modelTranscriptOpenedCodec.kind);

  invariant(opened !== undefined, 'the compaction wrote no opening');

  return opened.sequence;
}

// A later opening reads its recent turns from after the newest turn the summary covers. An answer
// that reported no usage leaves the summary's usage and dollars out.
function buildSummaryRecord(loop: LoopStep, answer: CompactionAnswer): RecordInput {
  const run = loop.step.run;
  const usage = answer.frame.usage;
  const prices = run.profile.profile.prices;
  const turnEnded = loop.records.findLast((record) => record.kind === modelTurnEndedCodec.kind);

  return buildModelRecord(
    { definitions: run.context.definitions, model: run.model },
    modelSessionSummarizedCodec,
    {
      payload: {
        throughSequence: turnEnded?.sequence ?? 0,
        trigger: answer.trigger,
        ...(answer.contextSize === null ? {} : { contextSize: answer.contextSize }),
        summaryTokens: countTextTokens(answer.summary),
        isCut: false,
        ...(usage === undefined
          ? {}
          : {
              usage: {
                inputTokens: usage.uncachedInputTokens,
                outputTokens: usage.outputTokens,
                cacheReadTokens: usage.cacheReadTokens,
                cacheWriteTokens: usage.cacheWrite5mTokens + usage.cacheWrite1hTokens,
              },
            }),
        ...(prices === null || usage === undefined
          ? {}
          : { dollars: buildCallCost(usage, prices) }),
      },
      text: answer.summary,
    },
  );
}

function getSummarySequence(records: readonly LogRecord[]): number {
  const summary = records.find((record) => record.kind === modelSessionSummarizedCodec.kind);

  invariant(summary !== undefined, 'the compaction wrote no summary');

  return summary.sequence;
}
