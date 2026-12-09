import type { RecordInput } from '@heynixie/log/records';
import { messageFieldsSchema, modelMessageCodec, modelReplyCodec } from '@heynixie/models';
import { buildStepRunID } from '@heynixie/tasks/runner';
import invariant from 'tiny-invariant';
import { runLoopCall } from './run-loop-call';
import { toStoredUsage } from './to-stored-usage';
import type { AnswerFrame, LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeStepRecords } from './write-step-records';

// Stores the answer, then runs each of its calls in call order. The message and its reply share
// one transaction, and the reply is kept whatever becomes of the step. Gives false when another
// step ended the request first, and the answer is dropped.
export async function runLoopAnswer(
  loop: LoopStep,
  request: number,
  frame: AnswerFrame,
): Promise<boolean> {
  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.answer.arrived');
  }

  const calls = frame.message.content.filter((block) => block.type === 'call');
  const texts = frame.message.content.map((block) => (block.type === 'text' ? block.text : ''));
  const text = texts.join('');
  const reply = text === '' ? [] : [buildKeptReply(loop, request, text)];

  const written = await writeStepRecords(
    loop,
    [buildMessage(loop, request, frame), ...reply],
    request,
  );

  if (written === null) {
    return false;
  }

  await loop.step.run.onModelCall?.(frame.usage);

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.message.stored');
  }

  const [stored] = written;

  invariant(stored !== undefined, 'the message record was not written');

  for (const [place, call] of calls.entries()) {
    await runLoopCall(loop, stored.sequence, place, call);
  }

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.round.settled');
  }

  return true;
}

function buildKeptReply(loop: LoopStep, request: number, text: string): RecordInput {
  const run = loop.step.run;

  const payload = modelReplyCodec.parse({
    ...run.model,
    messageID: `loop-request-${request}`,
    runID: buildStepRunID(loop.step.input),
    isKept: true,
  });

  return {
    kind: modelReplyCodec.kind,
    definitions: run.context.definitions(),
    payload: modelReplyCodec.encode(payload),
    erasable: { text },
  };
}

function buildMessage(loop: LoopStep, request: number, frame: AnswerFrame): RecordInput {
  const run = loop.step.run;
  const calls = frame.message.content.filter((block) => block.type === 'call').length;

  const payload = modelMessageCodec.parse({
    ...run.model,
    request,
    stop: frame.stop,
    calls,
    usage: toStoredUsage(frame.usage),
  });

  return {
    kind: modelMessageCodec.kind,
    definitions: run.context.definitions(),
    payload: modelMessageCodec.encode(payload),
    erasable: messageFieldsSchema.parse({ message: frame.message }),
  };
}
