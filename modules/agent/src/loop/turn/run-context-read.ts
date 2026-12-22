import type { ReadTx } from '@heynixie/kernel';
import { StepOverError } from '@heynixie/threads';
import type { ContextBlock, ContextQuery, ContextSource } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectGivenSources } from './collect-given-sources.ts';
import { collectUnmatchedInputs } from './collect-unmatched-inputs.ts';
import { findFreshStart } from './find-fresh-start.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import { collectOpenTurn } from './pick-step.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import type { Moved, StepRun } from './types.ts';
import { waitForAbort } from './wait-for-abort.ts';

// Asks each context reader once for each batch of messages the turn reads. A reader that fails
// leaves a block that says so, so the model never takes a missing memory for an empty one.
export async function runContextRead(run: StepRun, turnID: string): Promise<Moved> {
  const turn = collectOpenTurn(run.records)?.records ?? [];
  const inputs = collectUnmatchedInputs(turn).filter((record) => !record.erased);

  const text = await run.ctx.read((tx) => readInputText(tx, inputs));

  const opening = run.records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const query: ContextQuery = {
    threadID: run.thread.threadID,
    text,
    epoch: (opening ?? findFreshStart(run.records))?.eventID ?? 'start',
    ...collectGivenSources(run.records),
    contextWindow: run.runtime.model?.contextWindow ?? 0,
    act: run.runtime.actForContext,
  };

  const blocks = await runUntilInterrupted(run, turnID, (interrupted) =>
    Promise.race([
      readAllBlocks(run, query, AbortSignal.any([run.ctx.signal, interrupted])),
      waitForAbort(interrupted).then(() => null),
    ]),
  );

  if (blocks === null) {
    return 'continue';
  }

  await run.ctx.write(async (tx) => {
    // The blocks may repeat a message that was forgotten since, and the next step rebuilds the
    // transcript without it, then reads context again.
    const hasErased = await readHasErased(tx, run, inputs);

    if (hasErased) {
      return;
    }

    const current = await readCurrentBlocks(tx, blocks);

    const sources = current.flatMap((block) => block.sources);
    const marks = current.flatMap((block) => block.marks ?? []);

    // The marks commit with the blocks they describe, so a source never counts an item as given
    // that the record lost, and a forget that erases the record drops its marks.
    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.context, {
      clear: {
        turnID,
        sources: sources.map((source) => ({ type: source.type, id: source.id })),
        marks,
      },
      payload: { blocks: current.map((block) => ({ title: block.title, text: block.text })) },
      references: sources.map((target) => ({ role: 'copies', target })),
    });
  });

  return 'continue';
}

async function readInputText(
  tx: ReadTx<LoopScope>,
  inputs: readonly LoopRecord[],
): Promise<string> {
  const opened = await tx.readPayloads(inputs.map((record) => record.eventID));

  const texts = inputs.map((record) => {
    const payload = opened.get(record.eventID);
    const text = payload?.kind === 'present' ? payload.payload['text'] : undefined;

    return typeof text === 'string' ? text : '';
  });

  return texts.join('\n\n');
}

interface ReadBlock {
  readonly block: ContextBlock;

  // the log's newest seq just before the block's reader began
  readonly startSeq: number;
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

    const issue = pickMarkIssue(blocks.flatMap((block) => block.marks ?? []));

    return issue === null ? blocks : buildFailedBlocks(issue);
  } catch (error) {
    if (error instanceof StepOverError) {
      throw error;
    }

    const detail = error instanceof Error ? error.message : String(error);

    return buildFailedBlocks(detail);
  }
}

function buildFailedBlocks(detail: string): ContextBlock[] {
  return [
    {
      title: 'Context that could not be read',
      text: `Part of your context failed to load: ${detail}`,
      sources: [],
    },
  ];
}

async function readHasErased(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  inputs: readonly LoopRecord[],
): Promise<boolean> {
  const records = await readThreadRecords(tx, run.thread.threadID);

  const erased = new Set(records.flatMap((record) => (record.erased ? [record.eventID] : [])));

  return inputs.some((input) => erased.has(input.eventID));
}

// The blocks, with one that quotes something forgotten since it was read shown as failed.
async function readCurrentBlocks(
  tx: ReadTx<LoopScope>,
  blocks: readonly ReadBlock[],
): Promise<readonly ContextBlock[]> {
  const current: ContextBlock[] = [];

  for (const read of blocks) {
    const block = read.block;

    const hasForgotten = await readHasForgotten(tx, block.sources, read.startSeq);

    const shown = hasForgotten ? buildFailedBlocks('something it quotes was forgotten') : [block];

    current.push(...shown);
  }

  return current;
}
