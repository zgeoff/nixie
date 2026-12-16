import type { JsonObject, JsonValue, WriteTx } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import type { CallRef, LoopRecord } from '../state/types.ts';
import { renderCallResult } from './render-call-result.ts';
import { sendUpdate } from './send-update.ts';
import { isJsonObject } from './to-json-object.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Records the call's intent, sends it as the assistant, and records its result. A call core stopped
// before it ran records stopped, and the next pass sends it again.
export async function runCall(run: StepRun, turnID: string, call: CallRef): Promise<Moved> {
  const spec = run.runtime.tools.find((tool) => tool.name === call.name);
  const input = run.ctx.transaction((tx) => readCallInput(tx, run.records, call.id));

  if (spec === undefined || input === null) {
    writeLoopEvent(run, LOOP_KINDS.callEnded, {
      open: { turnID, callID: call.id, outcome: 'invalid' },
      payload: {
        text:
          spec === undefined
            ? `You have no tool named ${call.name}.`
            : 'The call was forgotten before it ran, so it did not run.',
        isError: true,
      },
    });

    return 'continue';
  }

  const threadID = run.thread.threadID;

  writeLoopEvent(run, LOOP_KINDS.callStarted, {
    open: { turnID, callID: call.id, operation: spec.operation },
    payload: {},
  });

  sendUpdate(run.runtime, { kind: 'call', threadID, turnID, name: call.name });

  const result = await run.runtime.dispatch(spec.operation, input);

  const rendered = renderCallResult(spec.operation, result);

  const sources =
    result.kind === 'done' && spec.sources !== undefined ? spec.sources(result.value) : [];

  writeLoopEvent(run, LOOP_KINDS.callEnded, {
    open: {
      turnID,
      callID: call.id,
      outcome: rendered.outcome,
      ...(rendered.holdID === undefined ? {} : { holdID: rendered.holdID }),
      sources: sources.map((source) => ({ type: source.type, id: source.id })),
    },
    payload:
      rendered.outcome === 'stopped' ? {} : { text: rendered.text, isError: rendered.isError },
    references: sources.map((target) => ({ role: 'copies', target })),
  });

  sendUpdate(run.runtime, {
    kind: 'call-ended',
    threadID,
    turnID,
    name: call.name,
    outcome: rendered.outcome,
  });

  return rendered.outcome === 'stopped' ? 'wait' : 'continue';
}

function readCallInput(
  tx: WriteTx,
  records: readonly LoopRecord[],
  callID: string,
): JsonObject | null {
  const message = records.findLast(
    (record) => record.kind === 'message' && record.calls.some((call) => call.id === callID),
  );

  if (message === undefined || message.erased) {
    return null;
  }

  const opened = tx.readPayload(message.eventID);
  const answer = opened.kind === 'present' ? opened.payload['message'] : undefined;
  const content = isJsonObject(answer) ? answer['content'] : undefined;

  if (!Array.isArray(content)) {
    return null;
  }

  const blocks: readonly JsonValue[] = content;

  const block = blocks.find(
    (candidate) =>
      isJsonObject(candidate) && candidate['type'] === 'call' && candidate['id'] === callID,
  );

  const input = isJsonObject(block) ? block['input'] : undefined;

  return isJsonObject(input) ? input : null;
}
