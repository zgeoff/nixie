import type { LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import {
  modelInputAddedCodec,
  modelRequestStartedCodec,
  modelTranscriptOpenedCodec,
  removeTranscriptKeys,
  serializeInput,
} from '@heynixie/models';
import { collectNamedInbox } from './build-loop-result';
import { collectTranscript } from './collect-transcript';
import { collectTurnRecords } from './collect-turn-records';
import { hashText } from './hash-text';
import { pickOpeningReason } from './pick-opening-reason';
import { readLoopSystemPrompt } from './read-loop-system-prompt';
import { readLoopTurnInput } from './read-loop-turn-input';
import type { LoopStep } from './types';
import { writeOpening } from './write-opening';
import { writeStepRecords } from './write-step-records';

// Writes an opening record when the thread needs one, then the unread inbox as one input record.
// A turn with no inbox input yet, such as a started task's first, gets the preamble alone.
export async function writeTurnInput(loop: LoopStep): Promise<void> {
  const run = loop.step.run;

  const tools = await run.endpoint.readTools(loop.token);
  const system = await readLoopSystemPrompt(loop.step);

  const turn = collectTurnRecords(loop.records);

  const reason = pickOpeningReason(loop.records, {
    isTurnStart: !turn.some((record) => record.kind === modelRequestStartedCodec.kind),
    systemHash: hashText(system),
    toolsHash: hashText(serializeInput(tools)),
    model: run.model.model,
    profile: run.model.profile,
    nowMs: run.context.clock.now(),
    expireAfterMs: loop.loop.expireAfterMs,
  });

  const start = reason === null ? null : await writeOpening(loop, reason, { system, tools });

  if (reason === null) {
    await removeKeysBeforeUnsentOpening(loop);
  }

  const turnInputs = collectTranscript(loop.records).filter(
    (record) => isInboxInput(record) && turn.some((entry) => entry.sequence === record.sequence),
  );

  const named = collectNamedInbox(turnInputs);
  const unread = loop.step.input.inbox.filter((record) => !named.has(record.sequence));

  if (unread.length === 0 && turnInputs.length > 0) {
    return;
  }

  const current = await readCurrentRecords(loop, unread);
  const rendered = await readLoopTurnInput(loop.step, current, { start, isOpening: false });

  const payload = modelInputAddedCodec.parse({
    ...run.model,
    source: 'inbox',
    read: rendered.read,
    marks: rendered.marks,
  });

  await writeStepRecords(loop, [
    {
      kind: modelInputAddedCodec.kind,
      definitions: run.context.definitions(),
      payload: modelInputAddedCodec.encode(payload),
      erasable: { messages: rendered.messages },
    },
  ]);
}

// A kill between an opening's commit and the removal of the keys before it leaves those keys
// readable. No request has gone since such an opening, so the step removes them again.
async function removeKeysBeforeUnsentOpening(loop: LoopStep): Promise<void> {
  const opening = pickUnsentOpening(loop.records);

  if (opening !== null) {
    await removeTranscriptKeys(loop.step.run.context.log, loop.step.input.taskID, opening);
  }
}

// the sequence of the newest opening when no request followed it
function pickUnsentOpening(records: readonly LogRecord[]): number | null {
  const opening = records.findLast((record) => record.kind === modelTranscriptOpenedCodec.kind);

  if (opening === undefined) {
    return null;
  }

  const isSent = records.some(
    (record) => record.kind === modelRequestStartedCodec.kind && record.sequence > opening.sequence,
  );

  return isSent ? null : opening.sequence;
}

function isInboxInput(record: LogRecord): boolean {
  return (
    record.kind === modelInputAddedCodec.kind &&
    modelInputAddedCodec.decode(record.payload).source === 'inbox'
  );
}

// The step read its inbox before the session guard, and a forget can remove a key in between. The
// guard holds off any later cleanup, so a read here renders no text that a forget took.
async function readCurrentRecords(
  loop: LoopStep,
  records: readonly LogRecord[],
): Promise<readonly LogRecord[]> {
  if (records.length === 0) {
    return records;
  }

  const entries = await readRecords(loop.step.run.context.log, {
    afterSequence: 0,
    sequences: records.map((record) => record.sequence),
    limit: records.length,
  });

  return entries.map((entry) => entry.record);
}
