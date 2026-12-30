import { LOOP_KINDS, SILENT_END_NAME } from '../constants.ts';
import type { ToolUseRef } from '../state/types.ts';
import { buildToolUse } from './build-tool-use.ts';
import { readSentTools } from './read-sent-tools.ts';
import { readToolUseInput } from './read-tool-use-input.ts';
import { runKeyedToolUse } from './run-keyed-tool-use.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Records the use's start, hands it to the tool surface under its key, and records its result.
export async function runToolUse(run: StepRun, turnID: string, ref: ToolUseRef): Promise<Moved> {
  if (ref.name === SILENT_END_NAME) {
    return runSilentEnd(run, turnID, ref);
  }

  const read = await run.ctx.read(async (tx) => {
    const input = await readToolUseInput(tx, run.records, ref.id);

    return input === null ? null : { input, loaded: await readSentTools(tx, run.records, ref.id) };
  });

  if (read === null) {
    await writeLoopEvent(run, LOOP_KINDS.toolUseEnded, {
      clear: { turnID, toolUseID: ref.id, outcome: 'invalid' },
      payload: { text: 'The call could not be opened, so it did not run.', isError: true },
    });

    return 'continue';
  }

  const threadID = run.thread.threadID;

  await writeLoopEvent(run, LOOP_KINDS.toolUseStarted, {
    clear: { turnID, toolUseID: ref.id, name: ref.name },
    payload: {},
  });

  sendUpdate(run.runtime, { kind: 'call', threadID, turnID, name: ref.name });

  return runKeyedToolUse(run, { turnID, ref, use: buildToolUse(run, ref, read) });
}

async function runSilentEnd(run: StepRun, turnID: string, ref: ToolUseRef): Promise<Moved> {
  const request = run.records.findLast((record) => record.kind === 'request-started');

  if (request?.purpose === 'compaction') {
    await writeLoopEvent(run, LOOP_KINDS.toolUseEnded, {
      clear: { turnID, toolUseID: ref.id, outcome: 'invalid' },
      payload: { text: 'Write the summary before you end the turn.', isError: true },
    });

    return 'continue';
  }

  await writeLoopEvent(run, LOOP_KINDS.toolUseEnded, {
    clear: {
      turnID,
      toolUseID: ref.id,
      outcome: 'done',
      endsTurn: true,
    },
    payload: { text: 'This turn ends with nothing sent. Write no more text.', isError: false },
  });

  return 'continue';
}
