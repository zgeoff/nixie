import type { ReadTx } from '@heynixie/kernel';
import type { ToolOutcome } from '../../types.ts';
import { CUT_ACTION_TEXT, FORGOTTEN_RESULT_TEXT, LOOP_KINDS } from '../constants.ts';
import { toFilesClear } from '../state/to-files-clear.ts';
import type { KeptFiles, ToolUseRef } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickShownItemIssue } from './pick-shown-item-issue.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import { readKeptFiles } from './read-kept-files.ts';
import { sendToolUseEnded } from './send-tool-use-ended.ts';
import { toStoredTool } from './to-stored-tool.ts';
import type { KeyedUse, Moved, StepRun } from './types.ts';
import { writeToolUseText } from './write-tool-use-text.ts';
import { writeUseActed } from './write-use-acted.ts';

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

// Keeps a tool use's result. Its shown items sit in the clear, which a forget keeps, so a result with a
// shown item that could hold words is never kept.
async function writeToolUseEnd(run: StepRun, end: KeyedEnd): Promise<Moved> {
  const turnID = end.turnID;
  const ref = end.ref;
  const used = end.used;
  const issue = pickShownItemIssue(used.outcome.shownItems ?? []);

  // A repeat would bring the same shown item, so the tool use ends here and the turn goes on.
  if (issue !== null) {
    return writeToolUseText(run, turnID, ref, {
      outcome: 'unknown',
      text: `This call ran, and nixie could not keep its result: ${issue}.`,
    });
  }

  const kept = await readKeptFiles(run, { pictures: used.outcome.pictures }, true);

  await run.ctx.write(async (tx) => {
    const outcome = await readCurrentOutcome(tx, used.outcome, end.startSeq);

    const parts = buildToolUseEnd(turnID, ref.id, { ...used, outcome }, kept);

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.toolUseEnded, parts);

    if (used.outcome.actionID !== undefined) {
      await writeUseActed(tx, run.records, ref.id, used.outcome.actionID);
    }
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
    ? {
        ...withoutChanged(outcome),
        text: FORGOTTEN_RESULT_TEXT,
        sources: [],
        shownItems: [],
        loads: [],
        pictures: [],
      }
    : outcome;
}

function withoutChanged(outcome: ToolOutcome): ToolOutcome {
  const { changed: _, ...rest } = outcome;

  return rest;
}

type EndedUse = Pick<KeyedUse, 'outcome' | 'questionShortID'>;

// The result copies its sources, so forgetting one erases it and the next request renews.
function buildToolUseEnd(turnID: string, toolUseID: string, used: EndedUse, kept: KeptFiles) {
  const outcome = used.outcome;
  const sources = outcome.sources === 'untraced' ? [] : outcome.sources;
  const shownItems = outcome.shownItems ?? [];
  const loads = outcome.loads ?? [];

  // The question to the sources would hold a private action's words.
  const changed = outcome.isPrivate ? undefined : outcome.changed;

  return {
    clear: {
      turnID,
      toolUseID,
      outcome: outcome.kind,
      sources: sources.map((source) => ({ type: source.type, id: source.id })),
      ...(shownItems.length > 0 ? { shownItems: [...shownItems] } : {}),
      ...(loads.length > 0 ? { loads: loads.map((tool) => tool.name) } : {}),
      ...(outcome.isPrivate ? { private: true } : {}),
      ...(outcome.sources === 'untraced' ? { untraced: true } : {}),
      ...(used.questionShortID === null ? {} : { questionShortID: used.questionShortID }),
      ...(changed === undefined ? {} : { hasChanged: true }),
      ...(outcome.actionID === undefined ? {} : { actionID: outcome.actionID }),
      ...((outcome.pictures ?? []).length === 0
        ? {}
        : toFilesClear({ pictures: kept.pictures ?? [] })),
    },
    payload: {
      text: outcome.text,
      isError: outcome.isError,
      ...(changed === undefined ? {} : { changed: { ...changed } }),
      ...(loads.length > 0 ? { loads: loads.map((tool) => toStoredTool(tool)) } : {}),
    },
    references: [
      ...sources.flatMap((target) => [
        { role: 'copies', target },
        { role: 'quotes', target },
      ]),
      ...(outcome.actionID === undefined
        ? []
        : [{ role: 'quotes', target: { type: 'kernel.action', id: outcome.actionID } }]),
    ],
  };
}
