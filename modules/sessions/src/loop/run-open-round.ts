import { messageFieldsSchema } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { CallBlock } from './run-loop-call';
import { buildCallHooks, runLoopCall } from './run-loop-call';
import type { CallState, LoopStep } from './types';

// Settles each call of an open round that has no result, in call order. A call with no intent runs
// as a new call, unless its message lost its key, when nothing ran for it and the step drops it. A
// call with an intent is looked up and never run again.
export async function runOpenRound(
  loop: LoopStep,
  message: number,
  calls: readonly CallState[],
): Promise<void> {
  const blocks = readCallBlocks(loop, message);

  for (const [place, call] of calls.entries()) {
    if (call.result === null) {
      await runOpenCall(loop, { message, place, call, block: blocks?.[place] });
    }
  }
}

// null when a forget removed the message's key
function readCallBlocks(loop: LoopStep, message: number): CallBlock[] | null {
  const record = loop.records.find((candidate) => candidate.sequence === message);

  invariant(record !== undefined, `the thread holds no message ${message}`);

  if (record.erasable.status !== 'readable') {
    return null;
  }

  const content = messageFieldsSchema.parse(record.erasable.fields).message.content;

  return content.filter((block) => block.type === 'call');
}

interface OpenCall {
  readonly message: number;
  readonly place: number;
  readonly call: CallState;
  readonly block: CallBlock | undefined;
}

async function runOpenCall(loop: LoopStep, open: OpenCall): Promise<void> {
  if (open.call.intent === null) {
    if (open.block !== undefined) {
      await runLoopCall(loop, open.message, open.place, open.block);
    }

    return;
  }

  const intent = open.call.intent;
  const called = loop.records.find((record) => record.sequence === intent);

  invariant(called !== undefined, `the thread holds no call ${intent}`);

  await loop.step.run.endpoint.settleCall(loop.token, called, buildCallHooks(loop));
}
