import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { JsonObject, ReadTx } from '@heynixie/kernel';
import type { ToolOutcome } from '../../types.ts';
import { LOOP_KINDS, SILENT_END_TOOL, UNKNOWN_RESULT_TEXT } from '../constants.ts';
import { readNamedFiles } from '../pictures/read-named-files.ts';
import type { CallRef, LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { collectSeenResults } from './collect-seen-results.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import { sendUpdate } from './send-update.ts';
import { isJsonObject } from './to-json-object.ts';
import type { Moved, StepRun } from './types.ts';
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

  const surface = run.runtime.toolsFor?.(`${turnID}/${call.id}`) ?? run.surface;

  const outcome = await surface.use({
    threadID,
    toolUseID: call.id,
    name: call.name,
    input,
    ...collectSeenResults(run.records),
    signal: run.ctx.signal,
  });

  if (outcome.kind === 'stopped') {
    if (outcome.hasBegun === false) {
      await writeLoopEvent(run, LOOP_KINDS.callEnded, {
        clear: { turnID, callID: call.id, outcome: 'stopped', unstarted: true },
        payload: {},
      });

      sendUpdate(run.runtime, {
        kind: 'call-ended',
        threadID,
        turnID,
        name: call.name,
        outcome: 'stopped',
      });
    }

    return 'recheck';
  }

  if (outcome.isCut === true) {
    return runCutCall(run, turnID, call);
  }

  const pictures = await readNamedFiles(run.runtime.files, threadID, outcome.pictures);

  await writeLoopEvent(run, LOOP_KINDS.callEnded, buildCallEnd(turnID, call.id, outcome, pictures));

  sendUpdate(run.runtime, {
    kind: 'call-ended',
    threadID,
    turnID,
    name: call.name,
    outcome: outcome.kind,
  });

  return 'continue';
}

// A use that a stop cut after it began never runs again, and the model is told to check.
export async function runCutCall(run: StepRun, turnID: string, call: CallRef): Promise<Moved> {
  await writeLoopEvent(run, LOOP_KINDS.callEnded, {
    clear: { turnID, callID: call.id, outcome: 'unknown' },
    payload: { text: UNKNOWN_RESULT_TEXT, isError: true },
  });

  sendUpdate(run.runtime, {
    kind: 'call-ended',
    threadID: run.thread.threadID,
    turnID,
    name: call.name,
    outcome: 'unknown',
  });

  return 'continue';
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

async function readCallInput(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  callID: string,
): Promise<JsonObject | null> {
  const record = records.findLast(
    (candidate) => candidate.kind === 'call-input' && candidate.callID === callID,
  );

  if (record === undefined || record.erased) {
    return null;
  }

  const opened = await tx.readPayload(record.eventID);

  const input = opened.kind === 'present' ? opened.payload['input'] : undefined;

  return isJsonObject(input) ? input : null;
}

// The result copies its sources, so forgetting one erases it and the next request renews. Its
// marks sit in the clear, so a mark that could hold words fails the work, and the call ends unknown.
function buildCallEnd(
  turnID: string,
  callID: string,
  outcome: ToolOutcome,
  pictures: readonly JsonObject[],
) {
  const sources = outcome.sources === 'untraced' ? [] : outcome.sources;
  const marks = outcome.marks ?? [];
  const fileIDs = pictures.map((picture) => String(picture['id']));
  const copied = [...sources, ...fileIDs.map((id) => ({ type: FILE_SUBJECT_TYPE, id }))];
  const issue = pickMarkIssue(marks);

  if (issue !== null) {
    throw new TypeError(`the tool result of call ${callID} has a bad mark: ${issue}`);
  }

  return {
    clear: {
      turnID,
      callID,
      outcome: outcome.kind,
      sources: sources.map((source) => ({ type: source.type, id: source.id })),
      ...(marks.length > 0 ? { marks: [...marks] } : {}),
      ...(outcome.isPrivate ? { private: true } : {}),
      ...(outcome.sources === 'untraced' ? { untraced: true } : {}),
      ...(fileIDs.length === 0 ? {} : { fileIDs }),
    },
    payload: {
      text: outcome.text,
      isError: outcome.isError,
      ...(pictures.length === 0 ? {} : { pictures: [...pictures] }),
    },
    references: [
      ...copied.map((target) => ({ role: 'copies', target })),
      ...(outcome.actionID === undefined
        ? []
        : [{ role: 'quotes', target: { type: 'kernel.action', id: outcome.actionID } }]),
    ],
  };
}
