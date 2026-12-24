import type { ReadTx } from '@heynixie/kernel';
import { StepOverError } from '@heynixie/threads';
import type { ContextBlock, ContextQuery, ContextSource } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { buildFailedBlocks } from './build-failed-blocks.ts';
import { collectGivenSources } from './collect-given-sources.ts';
import { collectUnmatchedInputs } from './collect-unmatched-inputs.ts';
import { findFreshStart } from './find-fresh-start.ts';
import { pickShownItemIssue } from './pick-shown-item-issue.ts';
import { collectOpenTurn } from './pick-step.ts';
import { pickWords } from './pick-words.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import type { ReadBlock, StepRun, TurnContext } from './types.ts';
import { waitForAbort } from './wait-for-abort.ts';

// Asks each context reader once for each batch of messages the turn reads, and as a transcript opens.
// It returns null once an interrupt cut the read. A reader that fails leaves a block that says so, so the
// model never takes a missing memory for an empty one.
export async function readTurnContext(
  run: StepRun,
  turnID: string,
  opening: ContextQuery['opening'],
): Promise<TurnContext | null> {
  const turn = collectOpenTurn(run.records)?.records ?? [];
  const inputs = collectUnmatchedInputs(turn).filter((record) => !record.erased);

  const text = await run.ctx.read((tx) => readInputText(tx, inputs));

  const start = run.records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const query: ContextQuery = {
    threadID: run.thread.threadID,
    text,
    zone: run.runtime.timeZone,
    epoch: (start ?? findFreshStart(run.records))?.eventID ?? 'start',
    ...collectGivenSources(run.records),
    contextWindow: run.runtime.model?.contextWindow ?? 0,
    model: run.runtime.model?.model ?? null,
    opening,
    act: run.runtime.actForContext,
  };

  const blocks = await runUntilInterrupted(run, turnID, (interrupted) =>
    Promise.race([
      readAllBlocks(run, query, AbortSignal.any([run.ctx.signal, interrupted])),
      waitForAbort(interrupted).then(() => null),
    ]),
  );

  return blocks === null ? null : { inputs, blocks };
}

async function readInputText(
  tx: ReadTx<LoopScope>,
  inputs: readonly LoopRecord[],
): Promise<string> {
  const opened = await tx.readPayloads(inputs.map((record) => record.eventID));

  const texts = inputs.map(
    (record) => pickWords(LOOP_KINDS.input, opened.get(record.eventID))?.text ?? '',
  );

  return texts.join('\n\n');
}

async function readAllBlocks(
  run: StepRun,
  query: ContextQuery,
  signal: AbortSignal,
): Promise<readonly ReadBlock[]> {
  const all: ReadBlock[] = [];

  for (const readContext of run.runtime.context) {
    const startSeq = await run.ctx.read((tx) => tx.readHeadSeq());
    const blocks = await readBlocks(readContext, query, signal);

    all.push(...blocks.map((block) => ({ block, startSeq })));
  }

  return all;
}

// A reader that fails, or marks a block wrongly, gives one block that says its part failed.
async function readBlocks(
  readContext: ContextSource,
  query: ContextQuery,
  signal: AbortSignal,
): Promise<readonly ContextBlock[]> {
  try {
    const blocks = await readContext(query, signal);

    const issue = pickShownItemIssue(blocks.flatMap((block) => block.shownItems ?? []));

    return issue === null ? blocks : buildFailedBlocks(issue);
  } catch (error) {
    if (error instanceof StepOverError) {
      throw error;
    }

    const detail = error instanceof Error ? error.message : String(error);

    return buildFailedBlocks(detail);
  }
}
