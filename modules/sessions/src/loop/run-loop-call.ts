import type { WriteTransaction } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import { modelInputAddedCodec } from '@heynixie/models';
import type { StepCallHooks } from '@heynixie/tools/definition';
import type { WrittenResult } from '@heynixie/tools/run';
import { toResultMessage } from '@heynixie/tools/run';
import type { InputMessage } from '@heynixie/wire/loop';
import { mintBlockID } from '@heynixie/wire/text';
import { collectTurnStepKeys } from './collect-turn-step-keys';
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

  await loop.step.run.endpoint.runCall(loop.token, request, buildCallHooks(loop));

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.result.stored');
  }
}

// The turn's step keys reach the action queue's lookup, and each result's input record goes in the
// result's own transaction, so a call is answered once both are stored. Each write of the call
// checks the step's cut, as each of the step's own writes does.
export function buildCallHooks(loop: LoopStep): StepCallHooks {
  return {
    turnStepKeys: [...collectTurnStepKeys(loop.records), loop.step.input.stepKey],
    writeBesideResult: (tx, callKey, written) => writeToolInput(loop, tx, callKey, written),
    requireUncut: (tx) => requireStepUncut(tx, loop),
  };
}

// The model reads each image of a result once the loop step counts images; until then the input
// record holds the result's text alone.
async function writeToolInput(
  loop: LoopStep,
  tx: WriteTransaction,
  callKey: string,
  written: WrittenResult,
): Promise<void> {
  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.result.before');
  }

  const run = loop.step.run;
  const rendered = toResultMessage(written.settled, Number(callKey.split(':')[1]), mintBlockID);

  const message: InputMessage = {
    ...rendered.message,
    content: rendered.message.content.filter((block) => block.type === 'text'),
  };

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
      erasable: { messages: [message] },
    },
  ]);
}
