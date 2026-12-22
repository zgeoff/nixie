import type { ReadTx } from '@heynixie/kernel';
import type { ToolOutcome } from '../../types.ts';
import { CUT_ACTION_TEXT, FORGOTTEN_RESULT_TEXT, LOOP_KINDS } from '../constants.ts';
import type { CallRef } from '../state/types.ts';
import type { CallOutcome, LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import { sendUpdate } from './send-update.ts';
import type { KeyedUse, Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

export interface KeyedEnd {
  readonly turnID: string;
  readonly call: CallRef;
  readonly used: KeyedUse;

  // the log's newest seq just before the use began
  readonly startSeq: number;
}

// Keeps what a use under a key came to. One that a crash cut reads as unknown.
export function writeKeyedEnd(run: StepRun, end: KeyedEnd): Promise<Moved> {
  return end.used.isCut
    ? writeCallText(run, end.turnID, end.call, { outcome: 'unknown', text: CUT_ACTION_TEXT })
    : writeCallEnd(run, end);
}

// Keeps a call's result. Its marks sit in the clear, which a forget keeps, so a result with a mark that
// could hold words is never kept.
async function writeCallEnd(run: StepRun, end: KeyedEnd): Promise<Moved> {
  const turnID = end.turnID;
  const call = end.call;
  const used = end.used;
  const issue = pickMarkIssue(used.outcome.marks ?? []);

  // A repeat of the use would bring the same mark, so the call ends here and the turn goes on.
  if (issue !== null) {
    return writeCallText(run, turnID, call, {
      outcome: 'unknown',
      text: `This call ran, and nixie could not keep its result: ${issue}.`,
    });
  }

  await run.ctx.write(async (tx) => {
    const outcome = await readCurrentOutcome(tx, used.outcome, end.startSeq);

    const parts = buildCallEnd(turnID, call.id, { ...used, outcome });

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.callEnded, parts);
  });

  sendCallEnded(run, turnID, call, used.outcome.kind);

  return 'continue';
}

// The outcome, with no words left when its action, or something it quotes, was forgotten since the use
// began. A forget erases only the copies already kept.
async function readCurrentOutcome(
  tx: ReadTx<LoopScope>,
  outcome: ToolOutcome,
  startSeq: number,
): Promise<ToolOutcome> {
  const sources = outcome.sources === 'untraced' ? [] : outcome.sources;

  const action =
    outcome.actionID === undefined ? [] : [{ type: 'kernel.action', id: outcome.actionID }];

  const hasForgotten = await readHasForgotten(tx, [...sources, ...action], startSeq);

  return hasForgotten
    ? { ...outcome, text: FORGOTTEN_RESULT_TEXT, sources: [], marks: [] }
    : outcome;
}

type EndedUse = Pick<KeyedUse, 'outcome' | 'questionShortID'>;

// The result copies its sources, so forgetting one erases it and the next request renews.
function buildCallEnd(turnID: string, callID: string, used: EndedUse) {
  const outcome = used.outcome;
  const sources = outcome.sources === 'untraced' ? [] : outcome.sources;
  const marks = outcome.marks ?? [];

  return {
    clear: {
      turnID,
      callID,
      outcome: outcome.kind,
      sources: sources.map((source) => ({ type: source.type, id: source.id })),
      ...(marks.length > 0 ? { marks: [...marks] } : {}),
      ...(outcome.isPrivate ? { private: true } : {}),
      ...(outcome.sources === 'untraced' ? { untraced: true } : {}),
      ...(used.questionShortID === null ? {} : { questionShortID: used.questionShortID }),
    },
    payload: { text: outcome.text, isError: outcome.isError },
    references: [
      ...sources.map((target) => ({ role: 'copies', target })),
      ...(outcome.actionID === undefined
        ? []
        : [{ role: 'quotes', target: { type: 'kernel.action', id: outcome.actionID } }]),
    ],
  };
}

interface CallText {
  readonly outcome: 'interrupted' | 'unknown';
  readonly text: string;
}

// Ends a call with words of the loop's own, since it has no result.
export async function writeCallText(
  run: StepRun,
  turnID: string,
  call: CallRef,
  ended: CallText,
): Promise<Moved> {
  await writeLoopEvent(run, LOOP_KINDS.callEnded, {
    clear: { turnID, callID: call.id, outcome: ended.outcome },
    payload: { text: ended.text, isError: true },
  });

  sendCallEnded(run, turnID, call, ended.outcome);

  return 'continue';
}

// Tells whoever follows the thread that a call ended.
function sendCallEnded(run: StepRun, turnID: string, call: CallRef, outcome: CallOutcome): void {
  sendUpdate(run.runtime, {
    kind: 'call-ended',
    threadID: run.thread.threadID,
    turnID,
    name: call.name,
    outcome,
  });
}
