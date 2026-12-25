import { CUT_ACTION_TEXT } from '../constants.ts';
import { readIsInterrupted } from '../state/read-is-interrupted.ts';
import { buildToolUse } from './build-tool-use.ts';
import type { Step } from './pick-step.ts';
import { readSentTools } from './read-sent-tools.ts';
import { readToolUseInput } from './read-tool-use-input.ts';
import { runKeyedToolUse } from './run-keyed-tool-use.ts';
import { runSkippedToolUse } from './run-skipped-tool-use.ts';
import type { Moved, StepRun } from './types.ts';
import { writeKeyedEnd } from './write-keyed-end.ts';
import { writeToolUseText } from './write-tool-use-text.ts';

type CutToolUse = Extract<Step, { readonly kind: 'end-tool-use' }>;

// Ends a use that a crash left with a start and no result. It is asked for again under its key, which
// acts once, or only looked up when the turn is over.
export async function runCutToolUse(run: StepRun, cut: CutToolUse): Promise<Moved> {
  const turnID = cut.turnID;
  const ref = cut.ref;

  const read = await run.ctx.read(async (tx) => {
    const input = await readToolUseInput(tx, run.records, ref.id);

    return input === null ? null : { input, loaded: await readSentTools(tx, run.records, ref.id) };
  });

  if (read === null) {
    return writeToolUseText(run, turnID, ref, { outcome: 'unknown', text: CUT_ACTION_TEXT });
  }

  const use = buildToolUse(run, ref, read);

  if (cut.stop === undefined) {
    return runKeyedToolUse(run, { turnID, ref, use });
  }

  const before = await run.ctx.read(async (tx) => ({
    startSeq: await tx.readHeadSeq(),
    isInterrupted: await readIsInterrupted(tx, run.thread.threadID, turnID),
  }));

  // A turn also stops at its limit or at another run, and only the user's interrupt aborts its uses.
  const signal = before.isInterrupted ? AbortSignal.abort() : use.signal;

  const found = await run.thread.step.readKeyed({ ...use, signal });

  return found === null
    ? runSkippedToolUse(run, turnID, ref, cut.stop)
    : writeKeyedEnd(run, { turnID, ref, used: found, startSeq: before.startSeq });
}
