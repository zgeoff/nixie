import type { ModelCallUsage } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { runLoopCall } from './run-loop-call';
import type { AnswerFrame, LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeLoopAnswer } from './write-loop-answer';

// Stores the answer, then runs each of its calls in call order. When another step ended the
// request first, the answer is dropped. An answer that holds no usage counts the estimate.
export async function runLoopAnswer(
  loop: LoopStep,
  request: number,
  answer: AnswerFrame,
  estimate: ModelCallUsage,
): Promise<void> {
  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.answer.arrived');
  }

  const frame = dropCutCalls(answer);
  const usage = frame.usage ?? estimate;
  const calls = frame.message.content.filter((block) => block.type === 'call');

  const written = await writeLoopAnswer(loop, { request, frame, estimate });

  if (written === null) {
    return;
  }

  await loop.step.run.onModelCall?.(usage);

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
}

// A call that an output cap cut holds part of its input, and a refusal runs nothing, so an answer
// that stopped either way keeps no call, in the stored message too, and recovery finds none.
function dropCutCalls(frame: AnswerFrame): AnswerFrame {
  if (frame.stop !== 'output_cap' && frame.stop !== 'refusal') {
    return frame;
  }

  const content = frame.message.content.filter((block) => block.type !== 'call');

  return { ...frame, message: { ...frame.message, content } };
}
