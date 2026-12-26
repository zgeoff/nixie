import type { ReadTx } from '@heynixie/kernel';
import type { ToolOutcome } from '../../types.ts';
import { CUT_ACTION_TEXT, FORGOTTEN_RESULT_TEXT, LOOP_KINDS } from '../constants.ts';
import { toFilesClear } from '../state/to-files-clear.ts';
import type { KeptFiles, ToolUseRef } from '../state/types.ts';
import type { LoopScope, ToolUseOutcome } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickShownItemIssue } from './pick-shown-item-issue.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import { readKeptFiles } from './read-kept-files.ts';
import { sendToolUseEnded } from './send-tool-use-ended.ts';
import { toStoredTool } from './to-stored-tool.ts';
import type { KeyedUse, Moved, StepRun } from './types.ts';

export interface KeyedEnd {
  readonly turnID: string;
  readonly ref: ToolUseRef;
  readonly used: KeyedUse;

  // the log's newest seq just before the use began
  readonly startSeq: number;
}

// Keeps what a use under a key came to.
export async function writeKeyedEnd(run: StepRun, end: KeyedEnd): Promise<Moved> {
  const turnID = end.turnID;
  const ref = end.ref;
  const ended = pickEndedOutcome(end.used);

  const kept = await readKeptFiles(run, { pictures: ended.pictures }, true);

  await run.ctx.write(async (tx) => {
    const outcome = await readCurrentOutcome(tx, ended, end.startSeq);

    const parts = buildToolUseEnd(
      turnID,
      ref.id,
      { outcome, questionShortID: end.used.questionShortID },
      kept,
    );

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.toolUseEnded, parts);
  });

  sendToolUseEnded(run, turnID, ref, ended.kind);

  return 'continue';
}

type EndedOutcome = Omit<ToolOutcome, 'kind'> & { readonly kind: ToolUseOutcome };

// What the log keeps of a use. One that a crash or an interrupt cut reads as unknown, and names its
// action, whose record says what became of it.
function pickEndedOutcome(used: KeyedUse): EndedOutcome {
  if (used.isCut) {
    return buildUnknownOutcome(used, CUT_ACTION_TEXT);
  }

  // Shown items sit in the clear, which a forget keeps, so a result with one that could hold words is
  // never kept. A repeat would bring the same one, so the tool use ends here and the turn goes on.
  const issue = pickShownItemIssue(used.outcome.shownItems ?? []);

  return issue === null
    ? used.outcome
    : buildUnknownOutcome(used, `This call ran, and nixie could not keep its result: ${issue}.`);
}

function buildUnknownOutcome(used: KeyedUse, text: string): EndedOutcome {
  const actionID = used.outcome.actionID;

  return {
    kind: 'unknown',
    text,
    isError: true,
    sources: [],
    ...(actionID === undefined ? {} : { actionID }),
  };
}

// The outcome, with no words left when its action, or something it quotes, was forgotten since the use
// began. A forget erases only the copies already kept.
async function readCurrentOutcome(
  tx: ReadTx<LoopScope>,
  outcome: EndedOutcome,
  startSeq: number,
): Promise<EndedOutcome> {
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

function withoutChanged(outcome: EndedOutcome): EndedOutcome {
  const { changed: _, ...rest } = outcome;

  return rest;
}

interface EndedUse {
  readonly outcome: EndedOutcome;
  readonly questionShortID: string | null;
}

// The result copies its sources, so forgetting one erases it and the next request renews.
function buildToolUseEnd(turnID: string, toolUseID: string, used: EndedUse, kept: KeptFiles) {
  const outcome = used.outcome;
  const sources = outcome.sources === 'untraced' ? [] : outcome.sources;
  const shownItems = outcome.shownItems ?? [];
  const loads = outcome.loads ?? [];
  const changed = outcome.changed;

  return {
    clear: {
      turnID,
      toolUseID,
      outcome: outcome.kind,
      sources: sources.map((source) => ({ type: source.type, id: source.id })),
      ...(shownItems.length > 0 ? { shownItems: [...shownItems] } : {}),
      ...(loads.length > 0 ? { loads: loads.map((tool) => tool.name) } : {}),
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
    copies: sources,
    references: [
      ...sources.map((target) => ({ role: 'quotes', target })),
      ...(outcome.actionID === undefined
        ? []
        : [{ role: 'quotes', target: { type: 'kernel.action', id: outcome.actionID } }]),
    ],
  };
}
