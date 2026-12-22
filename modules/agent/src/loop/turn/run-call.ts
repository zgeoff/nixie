import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS, SILENT_END_TOOL } from '../constants.ts';
import type { CallRef, LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { buildToolUse } from './build-tool-use.ts';
import { readCallInput } from './read-call-input.ts';
import { runKeyedCall } from './run-keyed-call.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Records the use's start, hands it to the tool surface under its key, and records its result.
export async function runCall(run: StepRun, turnID: string, call: CallRef): Promise<Moved> {
  if (call.name === SILENT_END_TOOL.name && run.thread.idleWake !== undefined) {
    return runSilentEnd(run, turnID, call);
  }

  const input = await run.ctx.read((tx) => readCallInput(tx, run.records, call.id));

  if (input === null) {
    await writeLoopEvent(run, LOOP_KINDS.callEnded, {
      clear: { turnID, callID: call.id, outcome: 'invalid' },
      payload: { text: 'The call could not be opened, so it did not run.', isError: true },
    });

    return 'continue';
  }

  const threadID = run.thread.threadID;

  await writeLoopEvent(run, LOOP_KINDS.callStarted, {
    clear: { turnID, callID: call.id, name: call.name },
    payload: {},
  });

  sendUpdate(run.runtime, { kind: 'call', threadID, turnID, name: call.name });

  return runKeyedCall(run, { turnID, call, use: buildToolUse(run, call, input) });
}

// Ends the turn with nothing sent, unless the owner wrote in it: an owner's message gets a reply.
async function runSilentEnd(run: StepRun, turnID: string, call: CallRef): Promise<Moved> {
  const hasOwnerMessage = await run.ctx.read((tx) => readHasOwnerInput(tx, run.records, turnID));

  await writeLoopEvent(run, LOOP_KINDS.callEnded, {
    clear: {
      turnID,
      callID: call.id,
      outcome: hasOwnerMessage ? 'invalid' : 'done',
      ...(hasOwnerMessage ? {} : { endsTurn: true }),
    },
    payload: hasOwnerMessage
      ? { text: 'This turn holds a message from the owner, so reply.', isError: true }
      : { text: 'This turn ends with nothing sent. Write no more text.', isError: false },
  });

  return 'continue';
}

async function readHasOwnerInput(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  turnID: string,
): Promise<boolean> {
  const inputs = records.filter(
    (record) => record.kind === 'input' && record.turnID === turnID && !record.wake,
  );

  const opened = await tx.readPayloads(inputs.map((record) => record.eventID));

  return [...opened.values()].some(
    (payload) => payload.kind === 'present' && payload.payload['from'] === 'owner',
  );
}
