import type { WriteTransaction } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import { modelInputAddedCodec } from '@heynixie/models';
import { testStepObservers } from '@heynixie/sandbox';
import type { StepCallHooks } from '@heynixie/tools/definition';
import type { KeyedResult, RenderedResult } from '@heynixie/tools/run';
import { toResultMessage } from '@heynixie/tools/run';
import { pickResultLoads } from '@heynixie/tools/search';
import { mintBlockID } from '@heynixie/wire/text';
import { buildCutNote } from './build-cut-note';
import { collectSkillsSeen } from './collect-skills-seen';
import { collectToolLoads } from './collect-tool-loads';
import { collectTranscript } from './collect-transcript';
import { collectTurnStepKeys } from './collect-turn-step-keys';
import { isWholeResultStored } from './is-whole-result-stored';
import { requireStepUncut } from './require-step-uncut';
import type { AnswerFrame, LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';

export type CallBlock = Extract<AnswerFrame['message']['content'][number], { type: 'call' }>;

// Runs one call of a stored message in process, through the existing tool call steps.
export async function runLoopCall(
  loop: LoopStep,
  message: number,
  place: number,
  call: CallBlock,
): Promise<void> {
  const request = { tool: call.name, input: call.input, callKey: `${message}:${place}` };

  const result = await loop.step.run.endpoint.runCall(
    loop.token,
    request,
    buildCallHooks(loop, message),
  );

  if (NIXIE_TEST_BUILD) {
    testStepObservers.get(loop.step.run.sandbox.spec)?.onResult(call.name, JSON.stringify(result));

    await waitAtLoopPoint(loop, 'loop.result.stored');
  }
}

// The turn's step keys reach the action queue's lookup, and each result's input record goes in the
// result's own transaction, so a call is answered once both are stored. Each write of the call
// checks the step's cut, as each of the step's own writes does.
export function buildCallHooks(loop: LoopStep, message?: number): StepCallHooks {
  // a call of the message at `message` gets the transcript's tool search as of that message
  const transcript = collectTranscript(loop.records);
  const toolSearch = message === undefined ? null : collectToolLoads(transcript, message);

  return {
    signal: loop.step.signal,
    turnStepKeys: [...collectTurnStepKeys(loop.records), loop.step.input.stepKey],
    writeBesideResult: (tx, callKey, written) => writeToolInput(loop, tx, callKey, written),
    requireUncut: (tx) => requireStepUncut(tx, loop),
    ...(message === undefined ? {} : { skillsSeen: collectSkillsSeen(transcript, message) }),
    ...(toolSearch === null ? {} : { toolSearch }),
  };
}

// The input record holds the result as the model reads it, with the tools a search's result loads,
// and the bytes of each of its images as attachments. The tool's own text past the cap is cut here,
// before the first request carries it. The result record keeps all of it.
async function writeToolInput(
  loop: LoopStep,
  tx: WriteTransaction,
  callKey: string,
  written: KeyedResult,
): Promise<void> {
  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.result.before');
  }

  const run = loop.step.run;

  // countTextTokens counts 4 characters to a token
  const maxChars = run.compaction.toolResultTokens * 4;

  const rendered = toResultMessage(
    written.settled,
    Number(callKey.split(':')[1]),
    mintBlockID,
    maxChars,
  );

  const skillsShown = written.settled.skillsShown?.map((skill) => ({ ...skill }));
  const loads = pickResultLoads(written.tool, written.settled);
  const wholeEvent = isWholeResultStored(written.settled) ? written.sequence : null;
  const capped = placeCutNote(rendered.message, rendered.cutText, wholeEvent);
  const message = loads === null ? capped : { ...capped, loads };

  const payload = modelInputAddedCodec.parse({
    ...run.model,
    source: 'tool',
    callKey,
    result: written.sequence,
    ...(rendered.endsTurn ? { endsTurn: true } : {}),
  });

  await writeRecordsInTransaction(tx, run.context.log, [
    {
      kind: modelInputAddedCodec.kind,
      definitions: run.context.definitions(),
      thread: loop.step.input.taskID,
      payload: modelInputAddedCodec.encode(payload),
      erasable: { messages: [message], ...(skillsShown === undefined ? {} : { skillsShown }) },
      attachments: rendered.images,
    },
  ]);
}

// A result whose text the cap cut gets a note in the block after that text, so the note never sits
// inside a fence.
function placeCutNote(
  message: RenderedResult['message'],
  cutText: string,
  eventID: number | null,
): RenderedResult['message'] {
  if (cutText === '') {
    return message;
  }

  const [text, ...rest] = message.content;

  return {
    ...message,
    content: [
      ...(text === undefined ? [] : [text]),
      { type: 'text', text: buildCutNote(cutText, eventID) },
      ...rest,
    ],
  };
}
