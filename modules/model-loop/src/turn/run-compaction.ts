import type { Ref } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { ModelRequest } from '../types.ts';
import { buildFittedMessages } from './build-fitted-messages.ts';
import { collectAnswerText } from './build-model-request.ts';
import { readModelRequest } from './read-model-request.ts';
import { renderCompactionInstruction } from './render-compaction-instruction.ts';
import { runModelRequest } from './run-model-request.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Sends the transcript with the summary instruction after it. A summary copies every record it
// carries words from, so forgetting any of them erases it. A failed request or an answer that is no
// summary leaves the transcript as it is. The turn's wakes stay out, as v1 left its clock out.
export async function runCompaction(run: StepRun, turnID: string): Promise<Moved> {
  const built = readModelRequest({
    ...run,
    records: run.records.filter(
      (record) => !(record.kind === 'input' && record.wake && record.turnID === turnID),
    ),
  });

  const settings = run.runtime.settings;

  const budgetTokens =
    settings.contextWindow * settings.compactionThreshold - settings.summaryTokens;

  const request: ModelRequest = {
    ...built,
    messages: [
      ...buildFittedMessages(built.messages, budgetTokens),
      { role: 'user', text: renderCompactionInstruction(settings.summaryTokens) },
    ],
  };

  const sent = await runModelRequest(run, turnID, 'compaction', request);

  if (sent.kind === 'stopped') {
    return 'wait';
  }

  if (sent.kind !== 'answer') {
    return 'continue';
  }

  const summary = collectAnswerText(sent.event.message);

  if (sent.event.stop !== 'end' || summary === '') {
    writeLoopEvent(run, LOOP_KINDS.requestEnded, {
      open: {
        turnID,
        requestID: sent.requestID,
        purpose: 'compaction',
        outcome: 'failed',
        error: 'unknown',
      },
      payload: { detail: 'the compaction answer held no summary' },
    });

    return 'continue';
  }

  const covers = collectCovers(run.records);

  writeLoopEvent(run, LOOP_KINDS.compacted, {
    open: {
      turnID,
      requestID: sent.requestID,
      covers: covers.map((ref) => ({ type: ref.type, id: ref.id })),
      unlinked: isUnlinked(run.records),
    },
    payload: { summary },
    references: covers.map((target) => ({ role: 'copies', target })),
  });

  return 'continue';
}

function collectCovers(records: readonly LoopRecord[]): Ref[] {
  const covers = new Map<string, Ref>();

  for (const record of records) {
    const refs = collectRecordRefs(record);

    for (const ref of refs) {
      covers.set(`${ref.type}/${ref.id}`, ref);
    }
  }

  return [...covers.values()];
}

function collectRecordRefs(record: LoopRecord): readonly Ref[] {
  if (record.kind === 'input') {
    return record.wake ? [] : [record.source];
  }

  if (record.kind === 'context' || record.kind === 'call-ended' || record.kind === 'renewed') {
    return record.sources;
  }

  if (record.kind === 'message') {
    return record.reply === null ? [] : [record.reply];
  }

  return record.kind === 'compacted' ? record.covers : [];
}

// Whether the summary can hold the words of a write with no link to what it made: a call the
// owner holds, or one a crash cut off before its result, since the transcript last opened, or an
// unlinked summary it carries on.
export function isUnlinked(records: readonly LoopRecord[]): boolean {
  const index = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[index];

  if (opening?.kind === 'compacted' && opening.unlinked && !opening.erased) {
    return true;
  }

  return records
    .slice(index + 1)
    .some(
      (record) =>
        record.kind === 'call-ended' &&
        (record.outcome === 'held' || record.outcome === 'unknown' || record.isUntraced),
    );
}
