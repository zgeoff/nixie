import type { ReadTx } from '@heynixie/kernel';
import type { ToolOutcome } from '../../types.ts';
import { CUT_ACTION_TEXT, FORGOTTEN_RESULT_TEXT, LOOP_KINDS } from '../constants.ts';
import type { ToolUseRef } from '../state/types.ts';
import type { LoopScope, ToolUseOutcome } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import { sendUpdate } from './send-update.ts';
import type { KeyedUse, Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

export interface KeyedEnd {
  readonly turnID: string;
  readonly ref: ToolUseRef;
  readonly used: KeyedUse;

  // the log's newest seq just before the use began
  readonly startSeq: number;
}

// Keeps what a use under a key came to. One that a crash cut reads as unknown.
export function writeKeyedEnd(run: StepRun, end: KeyedEnd): Promise<Moved> {
  return end.used.isCut
    ? writeToolUseText(run, end.turnID, end.ref, { outcome: 'unknown', text: CUT_ACTION_TEXT })
    : writeToolUseEnd(run, end);
}

// Keeps a tool use's result. Its marks sit in the clear, which a forget keeps, so a result with a
// mark that could hold words is never kept.
async function writeToolUseEnd(run: StepRun, end: KeyedEnd): Promise<Moved> {
  const turnID = end.turnID;
  const ref = end.ref;
  const used = end.used;
  const issue = pickMarkIssue(used.outcome.marks ?? []);

  // A repeat would bring the same mark, so the tool use ends here and the turn goes on.
  if (issue !== null) {
    return writeToolUseText(run, turnID, ref, {
      outcome: 'unknown',
      text: `This call ran, and nixie could not keep its result: ${issue}.`,
    });
  }

  await run.ctx.write(async (tx) => {
    const outcome = await readCurrentOutcome(tx, used.outcome, end.startSeq);

    const parts = buildToolUseEnd(turnID, ref.id, { ...used, outcome });

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.toolUseEnded, parts);
  });

  sendToolUseEnded(run, turnID, ref, used.outcome.kind);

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
function buildToolUseEnd(turnID: string, toolUseID: string, used: EndedUse) {
  const outcome = used.outcome;
  const sources = outcome.sources === 'untraced' ? [] : outcome.sources;
  const marks = outcome.marks ?? [];

  return {
    clear: {
      turnID,
      toolUseID,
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

interface ToolUseText {
  readonly outcome: 'interrupted' | 'unknown';
  readonly text: string;
}

// Ends a tool use with words of the loop's own, since it has no result.
export async function writeToolUseText(
  run: StepRun,
  turnID: string,
  ref: ToolUseRef,
  ended: ToolUseText,
): Promise<Moved> {
  await writeLoopEvent(run, LOOP_KINDS.toolUseEnded, {
    clear: { turnID, toolUseID: ref.id, outcome: ended.outcome },
    payload: { text: ended.text, isError: true },
  });

  sendToolUseEnded(run, turnID, ref, ended.outcome);

  return 'continue';
}

// Tells whoever follows the thread that a tool use ended.
function sendToolUseEnded(
  run: StepRun,
  turnID: string,
  ref: ToolUseRef,
  outcome: ToolUseOutcome,
): void {
  sendUpdate(run.runtime, {
    kind: 'call-ended',
    threadID: run.thread.threadID,
    turnID,
    name: ref.name,
    outcome,
  });
}
