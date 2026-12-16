import type { JsonObject, WriteTx } from '@heynixie/core';
import { LOOP_KINDS, SILENT_END_TOOL } from '../constants.ts';
import type { CallRef, LoopRecord } from '../state/types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectSeenSources } from './collect-seen-sources.ts';
import { renderCallResult } from './render-call-result.ts';
import { sendUpdate } from './send-update.ts';
import { isJsonObject } from './to-json-object.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Records the call's intent, sends it as the assistant, and records its result. A call core stopped
// before it ran records stopped, and the next pass sends it again.
export async function runCall(run: StepRun, turnID: string, call: CallRef): Promise<Moved> {
  if (call.name === SILENT_END_TOOL.name && run.thread.canEndSilently === true) {
    return runSilentEnd(run, turnID, call);
  }

  const spec = (run.thread.tools ?? run.runtime.tools).find((tool) => tool.name === call.name);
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

  const decision =
    run.runtime.gate === null
      ? ({ kind: 'run' } as const)
      : await run.runtime.gate(
          {
            threadID,
            name: call.name,
            operation: spec.operation,
            seen: collectSeenSources(run.records),
          },
          run.ctx.signal,
        );

  if (decision.kind === 'stop') {
    writeLoopEvent(run, LOOP_KINDS.callEnded, {
      open: {
        turnID,
        callID: call.id,
        outcome: 'gated',
        sources: decision.sources.map((source) => ({ type: source.type, id: source.id })),
      },
      payload: { text: decision.text, isError: true },
      references: decision.sources.map((target) => ({ role: 'copies', target })),
    });

    sendUpdate(run.runtime, {
      kind: 'call-ended',
      threadID,
      turnID,
      name: call.name,
      outcome: 'gated',
    });

    return 'continue';
  }

  writeLoopEvent(run, LOOP_KINDS.callStarted, {
    open: { turnID, callID: call.id, operation: spec.operation },
    payload: {},
  });

  sendUpdate(run.runtime, { kind: 'call', threadID, turnID, name: call.name });

  const dispatch = run.thread.dispatch ?? run.runtime.dispatch;

  const result = await dispatch(spec.operation, input);

  const rendered = renderCallResult(spec.operation, result);

  const sources =
    result.kind === 'done' && spec.sources !== undefined ? spec.sources(result.value) : [];

  const references = sources.map((target) => ({ role: 'copies', target }));
  const value = result.kind === 'done' ? result.value : undefined;
  const isPrivate = spec.isPrivate?.(input, value) === true;
  const isUntraced = result.kind === 'done' && spec.sources === undefined;
  const inputRecord = pickCallInput(run.records, call.id);

  run.ctx.transaction((tx) => {
    appendLoopEvent(tx, threadID, LOOP_KINDS.callEnded, {
      open: {
        turnID,
        callID: call.id,
        outcome: rendered.outcome,
        ...(rendered.holdID === undefined ? {} : { holdID: rendered.holdID }),
        sources: sources.map((source) => ({ type: source.type, id: source.id })),
        ...(isPrivate ? { private: true } : {}),
        ...(isUntraced ? { untraced: true } : {}),
      },
      payload:
        rendered.outcome === 'stopped' ? {} : { text: rendered.text, isError: rendered.isError },
      references,
    });

    // The input moves to a copy of what the call made, so forgetting that erases it too.
    if (references.length > 0 && inputRecord !== undefined) {
      appendLoopEvent(tx, threadID, LOOP_KINDS.callInput, {
        open: { turnID, callID: call.id },
        payload: { input },
        references,
      });

      tx.erase({ eventID: inputRecord.eventID });
    }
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

// Ends the turn with nothing sent, unless the owner wrote in it: an owner's message gets a reply.
function runSilentEnd(run: StepRun, turnID: string, call: CallRef): Moved {
  const hasOwnerMessage = run.ctx.transaction((tx) =>
    run.records.some((record) => {
      if (record.kind !== 'input' || record.turnID !== turnID || record.wake) {
        return false;
      }

      const opened = tx.readPayload(record.eventID);

      return opened.kind === 'present' && opened.payload['from'] === 'owner';
    }),
  );

  writeLoopEvent(run, LOOP_KINDS.callEnded, {
    open: {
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

function readCallInput(
  tx: WriteTx,
  records: readonly LoopRecord[],
  callID: string,
): JsonObject | null {
  const record = pickCallInput(records, callID);

  if (record === undefined || record.erased) {
    return null;
  }

  const opened = tx.readPayload(record.eventID);
  const input = opened.kind === 'present' ? opened.payload['input'] : undefined;

  return isJsonObject(input) ? input : null;
}

// The call's newest input record: the one the answer wrote, or the copy a result with sources made.
function pickCallInput(records: readonly LoopRecord[], callID: string): LoopRecord | undefined {
  return records.findLast((record) => record.kind === 'call-input' && record.callID === callID);
}
