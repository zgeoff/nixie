import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS, SILENT_END_TOOL } from '../constants.ts';
import type { CallRef, LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { buildToolUse } from './build-tool-use.ts';
import { getUseKey } from './get-use-key.ts';
import { readCallInput } from './read-call-input.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';
import { sendCallEnded, writeCallEnd, writeKeyedEnd } from './write-call-end.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Records the use's start, hands it to the tool surface, and records its result. Only a stop before
// any of it ran records stopped and runs again; any other stop records nothing, since prepare may
// have reached outside, so the next round ends it as unknown, as after a crash.
export async function runCall(run: StepRun, turnID: string, call: CallRef): Promise<Moved> {
  if (call.name === SILENT_END_TOOL.name && run.thread.canEndSilently === true) {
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

  const use = buildToolUse(run, call, input);

  if (run.thread.step !== undefined) {
    const used = await run.thread.step.runKeyed(getUseKey(run.records, call.id), use);

    return writeKeyedEnd(run, turnID, call, used);
  }

  const outcome = await run.surface.use(use);

  if (outcome.kind === 'stopped') {
    if (outcome.hasBegun === false) {
      await writeLoopEvent(run, LOOP_KINDS.callEnded, {
        clear: { turnID, callID: call.id, outcome: 'stopped', unstarted: true },
        payload: {},
      });

      sendCallEnded(run, turnID, call, 'stopped');
    }

    return 'recheck';
  }

  return writeCallEnd(run, turnID, call, outcome);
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
